import {it,expect} from 'vitest';
import {fixture} from './fixtures/railway-r39';
import {createOperatingBook,configureOpeningMaintenance,applyOperatingEvent} from '../src/rail/economy/operations';
it('F02 atomic opening configuration equals individual canonical events',async()=>{
 const f=await fixture(),b=f.opening.operations,opening=createOperatingBook(f.catalog,b.companyId,b.policy,b.opening),events=b.events;
 let expected=opening;for(const event of events)expected=applyOperatingEvent(f.catalog,expected,{expectedRevision:expected.revision,event});
 expect(configureOpeningMaintenance(f.catalog,opening,0,events)).toEqual(expected);
 expect(()=>configureOpeningMaintenance(f.catalog,opening,0,[events[0],events[0]])).toThrow();
 expect(()=>configureOpeningMaintenance(f.catalog,expected,expected.revision,events)).toThrow();
 expect(()=>configureOpeningMaintenance(f.catalog,opening,0,[{...events[0],atSimS:99}])).toThrow();
 expect(opening.events).toHaveLength(0);
});
