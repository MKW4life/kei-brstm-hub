import test from 'node:test';import assert from 'node:assert/strict';
import {packFiles} from '../lib/packFiles.ts';
import {battleGroups} from '../lib/packSlots.ts';
const track={id:314,title:'天国と地獄',brstm_url:'normal',brstm_lap3_url:'lap3'};
test('Delfino Pier and all ten battle stages export both normal and fast music without an override',()=>{
 const slots=battleGroups.flatMap(group=>group.slots);assert.equal(slots.length,10);
 for(const slot of slots){const files=packFiles(track,slot.outputNormal,slot.supportsLap3);assert.equal(files.length,2,slot.ja);assert.equal(files[1].url,'lap3');}
 const aqua=slots.find(slot=>slot.id==='venice')!;
 assert.deepEqual(packFiles(track,aqua.outputNormal,aqua.supportsLap3).map(f=>f.name),['n_venice_n.brstm','n_venice_f.brstm']);
});
