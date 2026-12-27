"""Four validated SQLite repositories in one atomic local store.

SQL stores configuration, optional event metadata and opt-in sealed recovery records.
No scan endpoint writes content. Fixed failure codes never include SQL/data.
"""
from contextlib import contextmanager
from datetime import datetime, timezone, timedelta
import hashlib
import hmac
import json
from pathlib import Path
import re
import secrets
import sqlite3
import threading
import time
import uuid
from helper.policy import POLICY, settings, rule, hostname

DEFAULT_DATABASE=Path(__file__).resolve().parents[1]/'.local/privacyguardian.sqlite3'
SCHEMA=Path(__file__).with_name('schema.sql')

class DatabaseUnavailable(Exception): pass
class Conflict(Exception): pass

def iso(seconds):
    return datetime.fromtimestamp(seconds,timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z')

def parse_iso(value):
    if not isinstance(value,str) or not re.fullmatch(r'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z',value): raise ValueError('invalid_timestamp')
    return datetime.fromisoformat(value.replace('Z','+00:00')).timestamp()

class Repository:
    def __init__(self,path=DEFAULT_DATABASE,*,clock=time.time):
        self.path=str(path); self.clock=clock; self.connection=None; self.lock=threading.RLock()

    def initialize(self):
        with self.lock:
            if self.connection is not None: return
            connection=None
            try:
                if self.path!=':memory:': Path(self.path).parent.mkdir(parents=True,exist_ok=True)
                connection=sqlite3.connect(self.path,timeout=.25,isolation_level=None,check_same_thread=False)
                connection.row_factory=sqlite3.Row
                connection.execute('PRAGMA busy_timeout=250')
                connection.execute('PRAGMA secure_delete=ON')
                version=connection.execute('PRAGMA user_version').fetchone()[0]
                if version not in (0,1): raise DatabaseUnavailable('unsupported_database_version')
                connection.execute('PRAGMA journal_mode=DELETE')
                # v0 means new/unversioned dictionaries: additive create/seed only.
                # No REPLACE, DROP, or resetting existing setting/rule/mute rows.
                connection.execute('BEGIN IMMEDIATE')
                if version==0:
                    statement=''
                    for line in SCHEMA.read_text(encoding='utf-8').splitlines(keepends=True):
                        statement+=line
                        if sqlite3.complete_statement(statement):
                            connection.execute(statement);statement=''
                    initial={**POLICY['defaults'],'_database_id':uuid.uuid4().hex,'_revision':1,
                             '_event_salt':secrets.token_hex(32),'_event_epoch':1}
                    for key,value in initial.items():
                        connection.execute('INSERT INTO user_settings(setting_key,setting_value,updated_at) VALUES(?,?,?) ON CONFLICT(setting_key) DO NOTHING',
                            (key,json.dumps(value,sort_keys=True),iso(self.clock())))
                    connection.execute('PRAGMA user_version=1')
                self._snapshot(connection) # Validate before committing an additive migration.
                connection.commit()
                self.connection=connection
            except Exception:
                if connection is not None:
                    if connection.in_transaction: connection.rollback()
                    connection.close()
                self.connection=None
                raise DatabaseUnavailable('database_unavailable') from None

    def close(self):
        with self.lock:
            if self.connection is not None: self.connection.close(); self.connection=None

    @contextmanager
    def transaction(self,write=False):
        with self.lock:
            try:
                if self.connection is None: raise DatabaseUnavailable('database_unavailable')
                self.connection.execute('BEGIN IMMEDIATE' if write else 'BEGIN')
                yield self.connection
                self.connection.commit()
            except (ValueError,Conflict):
                if self.connection is not None and self.connection.in_transaction: self.connection.rollback()
                raise
            except Exception:
                if self.connection is not None and self.connection.in_transaction:
                    try: self.connection.rollback()
                    except sqlite3.Error: pass
                raise DatabaseUnavailable('database_unavailable') from None

    def _values(self,c):
        # These validators inspect persisted configuration, not request fields.
        # Corruption must remain a database outage even during a write/event.
        try: return self._read_values(c)
        except (ValueError,KeyError,TypeError,OverflowError):
            raise DatabaseUnavailable('invalid_configuration') from None

    def _read_values(self,c):
        values={r['setting_key']:json.loads(r['setting_value']) for r in c.execute('SELECT * FROM user_settings')}
        if set(values)!=set(POLICY['defaults'])|{'_database_id','_revision','_event_salt','_event_epoch'}: raise DatabaseUnavailable('invalid_configuration')
        settings({k:values[k] for k in POLICY['defaults']})
        if not isinstance(values['_database_id'],str) or not re.fullmatch('[a-f0-9]{32}',values['_database_id']): raise DatabaseUnavailable('invalid_configuration')
        if not isinstance(values['_event_salt'],str) or not re.fullmatch('[a-f0-9]{64}',values['_event_salt']): raise DatabaseUnavailable('invalid_configuration')
        if any(type(values[k]) is not int or not 1<=values[k]<=9007199254740991 for k in ('_revision','_event_epoch')): raise DatabaseUnavailable('invalid_configuration')
        return values

    @staticmethod
    def stamp(snapshot): return snapshot['database_id']+'.'+str(snapshot['revision'])

    def _check(self,c,expected):
        v=self._values(c)
        if expected!=v['_database_id']+'.'+str(v['_revision']): raise Conflict('configuration_changed')
        return v

    def _set(self,c,key,value):
        c.execute('UPDATE user_settings SET setting_value=?,updated_at=? WHERE setting_key=?',
                  (json.dumps(value,sort_keys=True),iso(self.clock()),key))

    def _bump(self,c,v): self._set(c,'_revision',v['_revision']+1)

    def snapshot(self):
        try:
            with self.transaction() as c:
                return self._snapshot(c)
        except (ValueError,KeyError,TypeError): raise DatabaseUnavailable('invalid_configuration') from None

    def _snapshot(self,c):
        try: return self._read_snapshot(c)
        except (ValueError,KeyError,TypeError,OverflowError):
            raise DatabaseUnavailable('invalid_configuration') from None

    def _read_snapshot(self,c):
        v=self._values(c)
        rules=[]
        for r in c.execute('SELECT * FROM detection_rules ORDER BY rule_id'):
            item=dict(r)
            if type(item['rule_id']) is not int or not 1<=item['rule_id']<=2147483647 or item['enabled'] not in (0,1): raise DatabaseUnavailable('invalid_configuration')
            item['enabled']=bool(item['enabled']); rule({k:item[k] for k in ('label','pattern','rule_type','enabled')}); parse_iso(item['created_at']); rules.append(item)
        mutes=[]
        for r in c.execute('SELECT * FROM muted_domains ORDER BY domain_id'):
            m=dict(r)
            if type(m['domain_id']) is not int or not 1<=m['domain_id']<=9007199254740991 or hostname(m['domain'])!=m['domain']: raise DatabaseUnavailable('invalid_configuration')
            parse_iso(m['muted_until']); mutes.append(m)
        if len(rules)>POLICY['max_rules'] or len(mutes)>POLICY['max_mutes']: raise DatabaseUnavailable('invalid_configuration')
        return {'schema_version':1,'database_id':v['_database_id'],'revision':v['_revision'],
            'settings':settings({k:v[k] for k in POLICY['defaults']}),'rules':rules,'mutes':mutes,'event_epoch':v['_event_epoch']}

    def mutate(self,expected,operation,data):
        with self.transaction(True) as c:
            v=self._check(c,expected)
            if operation=='settings':
                for key,value in settings(data).items(): self._set(c,key,value)
            elif operation in ('rule_create','rule_update'):
                fields={'label','pattern','rule_type','enabled'}|({'rule_id'} if operation=='rule_update' else set())
                if not isinstance(data,dict) or set(data)!=fields: raise ValueError('invalid_rule')
                value=rule({k:data[k] for k in ('label','pattern','rule_type','enabled')} if operation=='rule_update' else data)
                if operation=='rule_create':
                    if c.execute('SELECT COUNT(*) FROM detection_rules').fetchone()[0]>=POLICY['max_rules']: raise ValueError('rule_limit_32')
                    c.execute('INSERT INTO detection_rules(label,pattern,rule_type,enabled,created_at) VALUES(?,?,?,?,?)',
                        (value['label'],value['pattern'],value['rule_type'],int(value['enabled']),iso(self.clock())))
                else:
                    if set(data)!=set(value)|{'rule_id'} or type(data['rule_id']) is not int: raise ValueError('invalid_rule_id')
                    if c.execute('UPDATE detection_rules SET label=?,pattern=?,rule_type=?,enabled=? WHERE rule_id=?',
                        (value['label'],value['pattern'],value['rule_type'],int(value['enabled']),data['rule_id'])).rowcount!=1: raise ValueError('rule_not_found')
            elif operation=='rule_delete':
                if not isinstance(data,dict) or set(data)!={'rule_id'} or type(data['rule_id']) is not int: raise ValueError('invalid_rule_id')
                if c.execute('DELETE FROM detection_rules WHERE rule_id=?',(data['rule_id'],)).rowcount!=1: raise ValueError('rule_not_found')
            elif operation=='mute':
                if not isinstance(data,dict) or set(data)!={'domain','seconds'} or type(data['seconds']) is not int or not 1<=data['seconds']<=POLICY['max_mute_seconds']: raise ValueError('mute_1_to_86400_seconds')
                domain=hostname(data['domain'])
                c.execute('DELETE FROM muted_domains WHERE muted_until <= ?',(iso(self.clock()),))
                if c.execute('SELECT COUNT(*) FROM muted_domains WHERE domain<>?',(domain,)).fetchone()[0]>=POLICY['max_mutes']: raise ValueError('mute_limit')
                c.execute('INSERT INTO muted_domains(domain,muted_until) VALUES(?,?) ON CONFLICT(domain) DO UPDATE SET muted_until=excluded.muted_until',
                    (domain,iso(self.clock()+data['seconds'])))
            elif operation=='unmute':
                if not isinstance(data,dict) or set(data)!={'domain'}: raise ValueError('hostname_only')
                c.execute('DELETE FROM muted_domains WHERE domain=?',(hostname(data['domain']),))
            elif operation=='clear_events':
                if data!={}: raise ValueError('invalid_clear')
                c.execute('DELETE FROM warning_events'); self._set(c,'_event_epoch',v['_event_epoch']+1)
            else: raise ValueError('invalid_operation')
            self._bump(c,v)
            result=self._snapshot(c) # Same write transaction: never commit then fail its readback.
        return result

    def event(self,data):
        fields={'event_id','event_epoch','domain','risk_level','category_counts','action_taken','processing_ms'}
        if not isinstance(data,dict) or set(data)!=fields: raise ValueError('invalid_event')
        if type(data['event_id']) is not int or not 1<=data['event_id']<=4503599627370495: raise ValueError('invalid_event')
        domain=hostname(data['domain'])
        counts=data['category_counts']
        if not isinstance(counts,dict) or not set(counts)<=set(POLICY['categories']) or any(type(n) is not int or not 1<=n<=2000 for n in counts.values()): raise ValueError('invalid_event')
        if data['risk_level'] not in ('low','moderate','high','critical') or data['action_taken'] not in ('cancel','continue') or type(data['processing_ms']) is not int or not 0<=data['processing_ms']<=60000 or type(data['event_epoch']) is not int: raise ValueError('invalid_event')
        with self.transaction(True) as c:
            v=self._values(c)
            if not v['event_storage_enabled'] or data['event_epoch']!=v['_event_epoch']: return {'stored':False,'reason':'events_off_or_cleared'}
            domain_hash=hmac.new(bytes.fromhex(v['_event_salt']),domain.encode('ascii'),hashlib.sha256).hexdigest()
            cursor=c.execute('INSERT INTO warning_events(event_id,event_time,domain_hash,risk_level,category_counts,action_taken,processing_ms) VALUES(?,?,?,?,?,?,?) ON CONFLICT(event_id) DO NOTHING',
                (data['event_id'],iso(self.clock()),domain_hash,data['risk_level'],json.dumps(counts,sort_keys=True),data['action_taken'],data['processing_ms']))
            stored=cursor.rowcount==1
            c.execute('DELETE FROM warning_events WHERE event_id IN (SELECT event_id FROM warning_events ORDER BY event_time DESC,event_id DESC LIMIT -1 OFFSET ?)',(POLICY['max_events'],))
            return {'stored':stored,'reason':'stored' if stored else 'already_recorded'}

    def summary(self):
        # Schema v1 permits intermediate actions such as opening Details.
        # Only final choices belong in either reporting surface.
        with self.transaction() as c:
            final = " FROM warning_events WHERE action_taken IN ('cancel','continue')"
            actions = dict(c.execute('SELECT action_taken,COUNT(*)' + final + ' GROUP BY action_taken'))
            return {'count': sum(actions.values()), 'actions': actions,
                    'risk_levels': dict(c.execute('SELECT risk_level,COUNT(*)' + final + ' GROUP BY risk_level'))}

    def activity(self, days):
        """Local calendar days including today. Only aggregates cross the API."""
        if type(days) is not int or days not in (0, 1, 7, 30):
            raise ValueError('invalid_period')
        now = self.clock()
        today = datetime.fromtimestamp(now).date()
        start = today - timedelta(days=days-1) if days else None
        since = iso(datetime.combine(start, datetime.min.time()).timestamp()) if start else ''
        with self.transaction() as c:
            enabled = self._values(c)['event_storage_enabled']
            retained = c.execute('SELECT COUNT(*) FROM warning_events').fetchone()[0]
            actions = {'cancel': 0, 'continue': 0}
            risks = dict.fromkeys(('low', 'moderate', 'high', 'critical'), 0)
            categories = dict.fromkeys(POLICY['categories'], 0)
            with_category = dict.fromkeys(categories, 0)
            continued_with_category = dict.fromkeys(categories, 0)
            rows = c.execute('SELECT action_taken,risk_level,category_counts FROM warning_events '
                             "WHERE action_taken IN ('cancel','continue') AND event_time>=? AND event_time<=?",
                             (since, iso(now)))
            for action, risk, counts in rows:
                actions[action] += 1
                risks[risk] += 1
                for category, count in json.loads(counts).items():
                    if type(count) is not int or not 1 <= count <= 2000:
                        raise DatabaseUnavailable('invalid_event')
                    categories[category] += count
                    with_category[category] += 1
                    if action == 'continue':
                        continued_with_category[category] += 1
            return dict(enabled=enabled, count=sum(actions.values()), actions=actions,
                        with_category=with_category, continued_with_category=continued_with_category,
                        risk_levels=risks, categories=categories, at_limit=retained >= POLICY['max_events'],
                        start=start.isoformat() if start else None, end=today.isoformat())

    def comparison(self, days, today, action, risk, category):
        """Two equal local calendar windows. Only daily aggregates leave SQLite's owner."""
        if (type(days) is not int or days not in (7, 14, 30) or type(today) is not bool
                or action not in ('all', 'cancel', 'continue')
                or risk not in ('all', 'low', 'moderate', 'high', 'critical')
                or category not in ('all', *POLICY['categories'])):
            raise ValueError('invalid_filters')
        now = self.clock()
        local = datetime.fromtimestamp(now)
        end = local.date() if today else local.date() - timedelta(days=1)
        first = end - timedelta(days=days*2-1)
        cutoff = end - timedelta(days=days)
        buckets = {}
        for i in range(days*2):
            date = first + timedelta(days=i)
            buckets[date] = dict(date=date.isoformat(), recorded=0, matched=0,
                                 continued=0, occurrences=0, with_findings=0)
        with self.transaction() as c:
            enabled = self._values(c)['event_storage_enabled']
            retained = c.execute('SELECT COUNT(*) FROM warning_events').fetchone()[0]
            rows = c.execute("SELECT event_time,action_taken,risk_level,category_counts FROM warning_events "
                             "WHERE action_taken IN ('cancel','continue') AND event_time<=?", (iso(now),))
            for stamp, choice, level, raw in rows:
                when = datetime.fromtimestamp(parse_iso(stamp))
                date = when.date()
                if date not in buckets or (today and date == cutoff and when.time() > local.time()):
                    continue
                row = buckets[date]
                row['recorded'] += 1
                if (action != 'all' and action != choice) or (risk != 'all' and risk != level):
                    continue
                counts = json.loads(raw)
                if (not isinstance(counts, dict) or not set(counts) <= set(POLICY['categories'])
                        or any(type(n) is not int or not 1 <= n <= 2000 for n in counts.values())):
                    raise DatabaseUnavailable('invalid_event')
                if category != 'all' and category not in counts:
                    continue
                row['matched'] += 1
                row['continued'] += int(choice == 'continue')
                row['with_findings'] += int(bool(counts))
                row['occurrences'] += sum(counts.values()) if category == 'all' else counts[category]
            series = list(buckets.values())
            return dict(enabled=enabled, at_limit=retained >= POLICY['max_events'],
                        previous=series[:days], current=series[days:])
