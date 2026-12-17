import {describe,expect,it} from 'vitest';
import {displayFinanceQuantity,parseFinanceQuantity} from '../src/ui/railway/finance-controls';
describe('finance form display units',()=>{
 it('posts exact paise and energy minor units without Number rounding',()=>{
  expect(parseFinanceQuantity('500000.09',2)).toBe('50000009');
  expect(parseFinanceQuantity('250.125',3)).toBe('250125');
  expect(parseFinanceQuantity('9007199254740999.98',2)).toBe('900719925474099998');
  expect(displayFinanceQuantity('50000009',2)).toBe('500000.09');
  expect(displayFinanceQuantity('250000',3)).toBe('250');
 });
 it('rejects out-of-precision, malformed, negative and zero input',()=>{
  for(const x of ['0','0.00','-1','1e4','1,23','1.001','12345678901234567890'])expect(parseFinanceQuantity(x,2)).toBe('');
  expect(parseFinanceQuantity('1.0001',3)).toBe('');
 });
});
