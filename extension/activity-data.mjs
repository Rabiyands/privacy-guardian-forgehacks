export const samples=Object.freeze({
  email:'Email the customer at demo@example.test',
  phone:'Call the customer on her private mobile 012-5550185.',
  payment_card:'Test card: 4111 1111 1111 1111',
  identity:'identity_id: PG-12345678',
  passport:'passport: PG1234567',
  ipv4:'Test server 192.0.2.1',
  credential:'Password: example-only-1234',
  custom_term:'Customer ID: CX-90813',
  person:'Customer: Mira Zafri',
  organisation:'Company: Bayu Cloud Sdn Bhd',
  location:'Our office is in London.'
});
const fields={actions:['cancel','continue'],risk_levels:['low','moderate','high','critical'],categories:Object.keys(samples)};

// Rank distinct final decisions. A hundred repetitions in one review
// contribute just one to its category's denominator.
export function insights(data) {
  const rows=Object.keys(samples).map(category=>{
    const occurrences=data.categories[category],reviews=data.with_category[category],
      continued=data.continued_with_category[category];
    if(!Number.isSafeInteger(continued) || !Number.isSafeInteger(reviews) ||
        continued<0 || continued>reviews || continued>data.actions.continue ||
        reviews-continued>data.actions.cancel || reviews>data.count ||
        occurrences<reviews || occurrences>reviews*2000) throw new Error('inconsistent_categories');
    return {category,occurrences,reviews,continued};
  });
  return rows.filter(r=>r.reviews).sort((a,b)=>b.continued-a.continued || b.reviews-a.reviews);
}

// Allowlist both axes of the export. Never serialize arbitrary helper fields.
export function reportCSV(data) {
  const date=value=>typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
  if(!date(data.end) || data.start!==null && !date(data.start) ||
    typeof data.enabled!=='boolean' || typeof data.at_limit!=='boolean' ||
    !Number.isSafeInteger(data.count) || data.count<0 || data.count>5000) throw new Error('invalid_report');
  const lines=['from_local,through_local,retention_limit_reached,measure,group,count'];
  function row(metric,key,n) {
    if(!Number.isSafeInteger(n) || n<0 || n>2000*data.count) throw new Error('invalid_count');
    lines.push([data.start??'all_retained',data.end,data.at_limit,metric,key,n].join(','));
  }
  row('reviewed_decisions','total',data.count);
  for(const [group,keys] of Object.entries(fields)) {
    let sum=0;
    for(const key of keys) {
      const n=data[group][key];
      row(group==='categories'?'final_occurrences':group, key,n);
      sum+=n;
    }
    if(group!=='categories' && sum!==data.count) throw new Error('inconsistent_total');
  }
  return lines.join('\r\n')+'\r\n';
}
