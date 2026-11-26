import {describe,it,expect} from 'vitest';
import {prepareScript} from '../../apps/api/src/sql-script.js';
describe('PostgreSQL script parsing',()=>{
 it('splits real statements while preserving quoted semicolons and UTF-8',async()=>{const statements=await prepareScript("SELECT 'привет; мир'; /* ; */ SELECT $$a;b$$;");expect(statements).toHaveLength(2);expect(statements[0]).toContain('привет; мир');expect(statements[1]).toContain('$$a;b$$');});
 it('rejects transaction control structurally, including after comments',async()=>{await expect(prepareScript('/* hi */ COMMIT; SELECT 1')).rejects.toThrow('managed transaction');await expect(prepareScript('COPY x FROM STDIN')).rejects.toThrow();});
 it('rejects empty and oversized scripts',async()=>{await expect(prepareScript('-- empty')).rejects.toThrow();await expect(prepareScript('SELECT 1;'.repeat(21))).rejects.toThrow('20 statements');});
});
