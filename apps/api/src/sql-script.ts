import {parse} from 'pgsql-parser';
export async function prepareScript(sql:string){
 const tree=await parse(sql);
 const statements=tree.stmts||[];
 if(!statements.length)throw Object.assign(new Error('Enter at least one SQL statement'),{statusCode:400});
 if(statements.length>20)throw Object.assign(new Error('A script can contain at most 20 statements'),{statusCode:400});
 const source=Buffer.from(sql,'utf8');
 return statements.map(raw=>{
  if(raw.stmt&&('TransactionStmt' in raw.stmt||'CopyStmt' in raw.stmt))throw Object.assign(new Error('Transaction control and COPY are not supported. QueryForge runs the complete script in one managed transaction.'),{statusCode:400});
  const start=raw.stmt_location||0;
  return source.subarray(start,raw.stmt_len?start+raw.stmt_len:source.length).toString('utf8');
 });
}
