import {it,expect} from 'vitest';
import {decodeReleaseRights,requireRegionRights} from '../src/rail/compliance/rights';
import registry from '../src/rail/compliance/release-rights.json';
it('C41 refuses real map without exact separately pinned redistribution clearance',()=>{const manifest={syntheticOnly:false,regionId:'real-example',graphSha256:'a'.repeat(64),tilesSha256:'b'.repeat(64),license:'ODbL-1.0',attribution:'© OpenStreetMap contributors'};expect(()=>requireRegionRights('c'.repeat(64),manifest)).toThrow('clearance');expect(()=>requireRegionRights('c'.repeat(64),{...manifest,syntheticOnly:true})).not.toThrow();expect(()=>decodeReleaseRights({...registry,productionAccepted:true})).toThrow();});
