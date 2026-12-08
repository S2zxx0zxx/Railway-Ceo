import {createElement,type ComponentProps} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it} from 'vitest';
import {FinanceExchangeVisuals} from '../src/ui/railway/FinanceExchangeVisuals';

type Finance=ComponentProps<typeof FinanceExchangeVisuals>['finance'];
type Holding={ownerId:string;shares:number};
const stock={
 bookPerShareMinor:'-12345',indicativePriceMinor:'100050',tradePriceMinor:null,circulatingNpcShares:250,
} as const;
const snapshot=(holdings:Holding[],rest:unknown=stock,issued=1000)=>({
 equity:{shares:{issued,holdings},companyContributionsMinor:'250050'},
 stock:rest,
}) as unknown as Finance;
const render=(finance:Finance)=>renderToStaticMarkup(createElement(FinanceExchangeVisuals,{finance}));

describe('exchange snapshot',()=>{
 it('draws only ownership allocated by the saved share ledger and renders exact Indian currency',()=>{
  const html=render(snapshot([{ownerId:'npc-ward',shares:250},{ownerId:'founder',shares:750}]));
  expect(html).toContain('stroke-dasharray="75 25"');
  expect(html).toContain('stroke-dashoffset="-75"');
  expect(html).toContain('750 shares');
  expect(html).toContain('250 shares');
  expect(html).toContain('−₹123.45');
  expect(html).toContain('₹1,000.50');
  expect(html).toContain('₹2,500.50');
  expect(html).toContain('Outside trading band');
  expect(html).not.toMatch(/trend|historic(?:al)? price/i);
 });
 it('does not invent a residual or substitute a 0 value when stock data is unavailable',()=>{
  const html=render(snapshot([{ownerId:'founder',shares:999}],null));
  expect(html).not.toContain('stroke-dasharray');
  expect(html).toContain('No reconciled issued-share balances');
  expect(html).toContain('has no stock valuation');
  expect(html).not.toContain('Game trade price per share');
 });
 it('represents founder-only ownership as 100% and does not suggest an NPC transfer can execute',()=>{
  const html=render(snapshot([{ownerId:'founder',shares:1000}],{...stock,tradePriceMinor:'105',circulatingNpcShares:0}));
  expect(html).toContain('stroke-dasharray="100 0"');
  expect(html).toContain('100%');
  expect(html).toContain('No NPC shares are in circulation.');
  expect(html).toContain('₹1.05');
 });
});
