import {useLayoutEffect,useRef,type ReactNode} from 'react';
import {X} from 'lucide-react';
import './game-overlay.css';

export function GameOverlay({title,onClose,tabs,busy=false,children}:{title:string;onClose:()=>void;tabs?:ReactNode;busy?:boolean;children:ReactNode}){
 const frame=useRef<HTMLDialogElement>(null);
 useLayoutEffect(()=>{const dialog=frame.current;if(dialog&&!dialog.open)dialog.showModal();return()=>{if(dialog?.open)dialog.close();};},[]);
 return <dialog className="rc-game-overlay" ref={frame} aria-label={title} aria-busy={busy}
   onCancel={event=>{event.preventDefault();if(!busy)onClose();}}
   onClick={event=>{if(event.target===event.currentTarget&&!busy)onClose();}}>
  <section className="rc-overlay-shell">
   <header className="rc-overlay-title"><h2>{title}</h2><button autoFocus className="rc-overlay-close" type="button" aria-label={`Close ${title.toLowerCase()}`} disabled={busy} onClick={onClose}><X aria-hidden="true"/></button></header>
   {tabs}
   <div className="rc-overlay-scroll" tabIndex={0} aria-label={title+' content'}>{children}</div>
  </section>
 </dialog>;
}
export function OverlayTabs<T extends string>({items,selected,onSelect,label,disabled=false}:{items:readonly {id:T;label:string}[];selected:T;onSelect:(id:T)=>void;label:string;disabled?:boolean}){
 return <nav className="rc-overlay-tabs" aria-label={label}>{items.map(({id,label})=><button key={id} type="button" aria-pressed={id===selected} disabled={disabled} onClick={()=>onSelect(id)}>{label}</button>)}</nav>;
}
export function OverlayBand({children}:{children:ReactNode}){return <h3 className="rc-overlay-band">{children}</h3>;}
