import {samples} from './activity-data.mjs';

const measures=['recorded','matched','continued','with_findings','occurrences'];
function check(valid) {if(!valid) throw new Error('invalid_comparison');}

// Use only known filters, valid local dates and bounded integers. Never
// serialize response objects or category labels supplied by a user.
export function summarize(data,filters) {
  const {days,today,action,risk,category}=filters;
  check([7,14,30].includes(days) && typeof today==='boolean' &&
    ['all','continue','cancel'].includes(action) &&
    ['all','low','moderate','high','critical'].includes(risk) &&
    ['all',...Object.keys(samples)].includes(category) &&
    typeof data.enabled==='boolean' && typeof data.at_limit==='boolean');
  const csv=[['window','local_date','partial_day','days','decision_filter','risk_filter','category_filter',
    'at_retention_limit','coverage',...measures].join(',')];
  let prior=null;
  const totals={};
  for(const window of ['previous','current']) {
    const rows=data[window];
    check(Array.isArray(rows) && rows.length===days);
    const sum=Object.fromEntries(measures.map(k=>[k,0]));
    sum.gaps=0;
    sum.start=rows[0].date;
    sum.end=rows.at(-1).date;
    for(const [i,row] of rows.entries()) {
      check(typeof row.date==='string' && /^\d{4}-\d{2}-\d{2}$/.test(row.date));
      const stamp=Date.parse(row.date+'T00:00:00Z');
      check(Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0,10)===row.date &&
        (prior===null || stamp===prior+86400000));
      prior=stamp;
      for(const k of measures) {
        check(Number.isSafeInteger(row[k]) && row[k]>=0);
        sum[k]+=row[k];
      }
      check(row.with_findings<=row.matched && row.matched<=row.recorded &&
        row.continued<=row.matched && row.with_findings<=row.occurrences &&
        row.occurrences<=row.with_findings*2000*Object.keys(samples).length &&
        (category==='all' || row.with_findings===row.matched) &&
        (action!=='cancel' || row.continued===0) && (action!=='continue' || row.continued===row.matched) &&
        (category!=='all' || action!=='all' || risk!=='all' || row.matched===row.recorded));
      if(!row.recorded) sum.gaps++;
      const coverage=!row.recorded?'no_records':row.matched?'matched':'filtered_out';
      csv.push([window,row.date,today && i===days-1,days,action,risk,category,data.at_limit,coverage,
        ...measures.map(k=>row[k])].join(','));
    }
    totals[window]=sum;
  }
  check(totals.current.recorded+totals.previous.recorded<=5000);
  return {...totals,csv:csv.join('\r\n')+'\r\n'};
}
