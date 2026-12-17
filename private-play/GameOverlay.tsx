import {useLayoutEffect,useRef,type ReactNode} from 'react';
import {Radio, X} from 'lucide-react';
import {createPortal} from 'react-dom';
import './game-overlay.css';

export function GameOverlay({title,onClose,tabs,busy=false,embedded=false,variant,children}:{title:string;onClose:()=>void;tabs?:ReactNode;busy?:boolean;embedded?:boolean;variant?:'finance';children:ReactNode}){
 const frame=useRef<HTMLDialogElement>(null);
 useLayoutEffect(()=>{const dialog=frame.current;if(dialog&&!dialog.open)dialog.showModal();return()=>{if(dialog?.open)dialog.close();};},[]);
 const close=()=>{if(!busy&&!frame.current?.querySelector('main[aria-busy="true"]'))onClose();};
 const contents=<dialog className="rc-game-overlay" data-embedded={embedded||undefined} data-deck-variant={variant} ref={frame} aria-label={title} aria-busy={busy}
   onCancel={event=>{event.preventDefault();close();}}
   onClick={event=>{if(event.target===event.currentTarget)close();}}>
  <section className="rc-overlay-shell">
   {!(variant==='finance'&&embedded)&&<header className="rc-overlay-title"><div><span className="rc-deck-serial"><Radio aria-hidden="true"/> {variant==='finance'?'RAILWAY CEO / FINANCE':'RAILWAY CONTROL'}</span>{!embedded&&<h2>{title}</h2>}</div><button autoFocus className="rc-overlay-close" type="button" aria-label={`Close ${title.toLowerCase()}`} disabled={busy} onClick={close}><X aria-hidden="true"/></button></header>}
   {tabs}
   <div className="rc-overlay-scroll" tabIndex={0} aria-label={title+' content'}>{children}</div>
  </section>
 </dialog>;
 return embedded&&typeof document!=='undefined'?createPortal(contents,document.body):contents;
}
export function OverlayTabs<T extends string>({items,selected,onSelect,label,disabled=false}:{items:readonly {id:T;label:string}[];selected:T;onSelect:(id:T)=>void;label:string;disabled?:boolean}){
 return <nav className="rc-overlay-tabs" aria-label={label}>{items.map(({id,label})=><button key={id} type="button" aria-pressed={id===selected} disabled={disabled} onClick={()=>onSelect(id)}>{label}</button>)}</nav>;
}
export function OverlayBand({children}:{children:ReactNode}){return <h3 className="rc-overlay-band">{children}</h3>;}
