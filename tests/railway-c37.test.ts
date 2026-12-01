import {it,expect} from 'vitest';
import {loadBundledGuest,prepareApprovedGuest} from '../src/rail/guest/release';
it('C37 absent reviewed scenario never reads a package or opens a save',async()=>{let called=false;expect(await loadBundledGuest({schemaVersion:1,scenarioSha256:null},async()=>{called=true;throw Error('unexpected');})).toBeNull();expect(called).toBe(false);});
it('C37 rejects unknown release pointer fields and unreviewed scope before runtime creation',async()=>{await expect(loadBundledGuest({schemaVersion:1,scenarioSha256:null,recipe:{}},async()=>null)).rejects.toThrow();await expect(prepareApprovedGuest({schemaVersion:1,scope:'SYNTHETIC_QA'},'a'.repeat(64))).rejects.toThrow();});
