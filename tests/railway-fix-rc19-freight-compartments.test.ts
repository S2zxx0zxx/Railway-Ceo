import {describe,expect,it} from 'vitest';
import {prepareFreightCompartments} from '../src/rail/economy/freight-compartments';
const assign=(bucketId:string,commodityId:string,wagonModelId:string,grossDensityGPerM3:number)=>({
 bucketId,commodityId,grossDensityGPerM3,declaredCapacityKg:70_000,
 wagons:{schemaVersion:1,axleLimitKg:21_000,consistTareKg:120_000,groups:[{wagonModelId,count:2,tareKg:20_000,vehiclePayloadKg:60_000,usableVolumePerWagonL:50_000,axlesPerWagon:4}]},
});
const parcel=assign('parcel-od','parcel','box',320_000),container=assign('container-od','container','flat',550_000);
const p={schemaVersion:1,assignments:[parcel,container],evidence:{classification:'CALIBRATED_GAME',sourceSha256:'3'.repeat(64)}};
const model={massKg:120_000,cargoCapacityKg:200_000};
describe('RC19 independently bounded sealed wagon banks',()=>{
 it('checks independent density and axle integer limits without borrowing spare space',()=>{
  const d=prepareFreightCompartments(p,model);
  expect(d.capacityKg).toBe(87_000);
  expect(d.limitKg('parcel-od')).toBe(32_000);
  expect(d.limitKg('container-od')).toBe(55_000);
  expect(d.project('container-od',55_000)).toMatchObject({commodityId:'container',groups:[{wagonModelId:'flat',bookedKg:55_000,maxLoadedAxleKg:11_875}]});
  expect(()=>d.project('parcel-od',32_001)).toThrow('booked kg');
  expect(()=>d.project('fake',1)).toThrow('Unregistered');
 });
 it('cannot double-assign wagons or run above overall rated capacity',()=>{
  expect(()=>prepareFreightCompartments({...p,assignments:[parcel,assign('container-od','container','box',550_000)]},model)).toThrow('two commodity');
  expect(()=>prepareFreightCompartments(p,{...model,cargoCapacityKg:86_999})).toThrow('rated consist');
  expect(()=>prepareFreightCompartments(p,{...model,massKg:119_000})).toThrow('consist authority');
 });
});
