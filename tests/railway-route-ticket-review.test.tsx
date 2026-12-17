import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it} from 'vitest';
import type {ComponentProps} from 'react';
import {RouteTicketReview,DepartureReceiptPanel} from '../private-play/RouteTicketReview';

type Review=ComponentProps<typeof RouteTicketReview>;
const noop=()=>{};
const makeReview=():Review=>({
  template:{
    id:'test-tmpl',
    stations:[{id:'a',name:'Origin'},{id:'b',name:'Intermediate'},{id:'c',name:'Terminus'}],
    durationS:5402,route:{distanceM:123100},
    inspection:{inspectionMode:'configured',checkedBps:3333,collectedBps:5000,subsidyProgramId:'programme'},
    claims:[{pricing:{kind:'passenger',classId:'std',policy:{baseMinor:'1000',rateMinorPerKm:'100',discountBps:1000,capMinor:'12000'}}}],
  } as unknown as Review['template'],
  capacitySeats:125,remainingDemand:481,allowDynamicFares:true,busy:false,
  onBack:noop,onPreview:noop,onConfirmLicence:noop,onDepart:noop,suggestedName:'B-Line',
});

describe('Route review reads real terms and does not skip confirmation',()=>{
  it('renders path, exact duration and fare from the runtime calculateFare rule',()=>{
    const html=renderToStaticMarkup(<RouteTicketReview {...makeReview()}/>);
    expect(html).toContain('Origin');
    expect(html).toContain('Intermediate');
    expect(html).toContain('Terminus');
    expect(html).toContain('123.1 km');
    expect(html).toContain('01:30:02');
    expect(html).toContain('125 seats');
    expect(html).toContain('481');
    expect(html).toContain('₹119.79');
    expect(html).toContain('33.33% checked');
    expect(html).toContain('AUTO SET TEMPLATE FARES');
    expect(html).toContain('PREVIEW ROUTE LICENCE');
    expect(html).not.toContain('>DEPART<');
    expect(html).not.toContain('Line alignment');
  });
  it('keeps verified pass-through stations out of the ordered calls',()=>{
    const html=renderToStaticMarkup(<RouteTicketReview {...makeReview()} passThrough={[{id:'p',name:'Pass point',distanceM:60000}]}/>);
    expect(html).toContain('Skipped stations (1)');
    expect(html).toContain('60 km · Skip');
    expect(html.split('</ol>')[0]).not.toContain('Pass point');
    expect(html).toContain('data-call="intermediate"');
    expect(html).toContain('>Stop</small>');
  });
  it('displays the actual line label when metadata is supplied',()=>{
    const props=makeReview();
    props.template={...props.template,risks:[{id:'batch01-line-label',reason:'Howrah chord line'}]} as unknown as Review['template'];
    const html=renderToStaticMarkup(<RouteTicketReview {...props}/>);
    expect(html).toContain('Howrah chord line');
  });
  it('blocks a conflicting licence payment and offers to stop repeats before switching',()=>{
    const html=renderToStaticMarkup(<RouteTicketReview {...makeReview()} feeMinor="52100" recurringConflict
      onCancelSeries={noop} onPrepareFuture={noop}/>);
    expect(html).toContain('STOP FUTURE REPEATS');
    expect(html).toMatch(/<button[^>]*disabled[^>]*>CONFIRM LICENCE/);
    expect(html).not.toContain('REVIEW ADVANCE RESERVATION');
  });
  it('only offers confirm after receiving a real licence fee and locks editable terms',()=>{
    const html=renderToStaticMarkup(<RouteTicketReview {...makeReview()} feeMinor="52100"/>);
    expect(html).toContain('CONFIRM LICENCE');
    expect(html).toContain('₹521.00');
    expect(html).not.toContain('AUTO SET TEMPLATE FARES');
    expect(html).not.toContain('>DEPART<');
  });
  it('discloses estimates without inventing actual revenue before settlement',()=>{
    type Trip=ComponentProps<typeof DepartureReceiptPanel>['trip'];
    const trip={receipt:{trainId:'trn-01',quote:{quote:{route:{distanceM:50000},expectedRevenueMinor:'35000',expectedCostMinor:'5000',reserveMinor:'7000',energy:[{unit:'mL',quantity:'2500'}]}}},closure:null,revenue:null,energy:null} as unknown as Trip;
    const html=renderToStaticMarkup(<DepartureReceiptPanel trip={trip} onClose={noop}/>);
    expect(html).toContain('TRAIN-1');
    expect(html).toContain('Pending settlement');
    expect(html).toContain('₹350.00');
    expect(html).toContain('2.5 L');
    expect(html).not.toContain('ACTUAL SALES');
  });
});
