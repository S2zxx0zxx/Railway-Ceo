import {renderToStaticMarkup} from 'react-dom/server';
import type {ComponentProps} from 'react';
import {describe,expect,it} from 'vitest';
import {FinanceEnergyVisuals,financeEnergyQuantity} from '../src/ui/railway/FinanceEnergyVisuals';

type Snapshot=ComponentProps<typeof FinanceEnergyVisuals>['finance'];
describe('finance energy visuals',()=>{
 it('converts exact base units without floating point drift',()=>{
  expect(financeEnergyQuantity('33001250','mL')).toBe('33,001.25 L');
  expect(financeEnergyQuantity('987654321987654321','Wh')).toBe('98,76,54,32,19,87,654.321 kWh');
  expect(financeEnergyQuantity('-1','mL')).toBe('−0.001 L');
 });
 it('renders actual stock, reservations, available capacity and recorded rates',()=>{
  const finance={energy:{inventory:[{unit:'mL',onHand:'6000',capacity:'10000',reserved:'2000',available:'4000',carryingCostMinor:'501'}]},
   market:{history:[{unit:'Wh',priceQuantity:'5000',points:[{simTimeS:100,priceMinor:'500'},{simTimeS:250,priceMinor:'575'}]}]}} as unknown as Snapshot;
  const html=renderToStaticMarkup(<FinanceEnergyVisuals finance={finance}/>);
  for(const value of ['6 L','10 L','2 L','4 L','₹5.01','aria-valuenow="60"','per 5 kWh','₹5.75','+₹0.75','Simulation second 250'])expect(html).toContain(value);
  expect(html).not.toContain('mL storage utilisation');
 });
 it('does not invent a trend or inventory when unavailable',()=>{
  const empty={energy:{inventory:[]},market:null} as unknown as Snapshot;
  const html=renderToStaticMarkup(<FinanceEnergyVisuals finance={empty}/>);
  expect(html).toContain('No energy storage configured.');
  expect(html).toContain('No saved market price history.');
  expect(html).not.toContain('role="meter"');
  const withOne={...empty,market:{history:[{unit:'Wh',priceQuantity:'1000',points:[{simTimeS:0,priceMinor:'500'}]}]}} as unknown as Snapshot;
  expect(renderToStaticMarkup(<FinanceEnergyVisuals finance={withOne}/>)).toContain('Only one observation. No trend yet.');
 });
});
