// Field 23 is now ordinary text rendered with the existing Unicode font in Office.
// Never reuse the stored legacy PNG for a new or revised document.
export function cmrPublicFields(fields){
  const copy={...fields};delete copy.stampBase64;return copy;
}
export async function stampCmrPdf(_db,bytes,fields){
  // Reject cached PNG-era clients rather than silently printing a missing field.
  if(typeof fields?.carrierCmrText!=='string'||fields.carrierCmrText.length>400)
    throw Object.assign(Error('Odśwież Office, aby wydrukować aktualny CMR.'),{status:409});
  return bytes;
}
