import { executeRoutingMessage, type RoutingReply, type AlternativeReply } from './rail-routing';
const scope=self as unknown as {onmessage:((event:MessageEvent<unknown>)=>void)|null;postMessage:(reply:RoutingReply|AlternativeReply)=>void};
scope.onmessage=async event=>{const reply=await executeRoutingMessage(event.data);scope.postMessage(reply);};
