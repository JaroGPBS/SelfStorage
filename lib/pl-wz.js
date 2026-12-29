// The crew symbol was verified at commit time. Never reinterpret old issues
// using today's user list. Legacy sessions can include a plate in the name.
export function tychIssueType(counterparty,crewSymbol){
  const name=String(counterparty||'').split(' | REJ:')[0].trim().toUpperCase();
  if(/^INPOST(?:$|[\s/])/.test(name))return 'INPOST';
  return name&&name===String(crewSymbol||'').trim().toUpperCase()?'CREW':'UNKNOWN';
}
