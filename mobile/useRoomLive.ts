import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { roomSocket } from './api';
import type { VoiceMessage, VoiceRequest } from './voiceCore';
import { CONNECT_MS,PING_MS,SILENCE_MS,retryDelay,terminalClose,isRoomSnapshot,type LiveStatus } from './livePolicy';

type Snapshot<R,G>={type:'snapshot';room:R|null;game:G|null;serverNow?:number};

/** One foreground socket per open table. No background polling. */
export function useRoomLive<R,G>(roomId:string|null,token:string,onSnapshot:(snapshot:Snapshot<R,G>)=>void,onVoice?:(message:VoiceMessage)=>void){
  const handler=useRef(onSnapshot);
  handler.current=onSnapshot;
  const voiceHandler=useRef(onVoice);voiceHandler.current=onVoice;
  const socketRef=useRef<WebSocket|null>(null);
  const sendVoice=useCallback((message:VoiceRequest)=>{
    const ws=socketRef.current;
    if(!ws||ws.readyState!==1)return false;
    try{ws.send(JSON.stringify(message));return true;}catch{return false;}
  },[]);
  const requestSnapshot=useCallback(()=>{
    const ws=socketRef.current;
    if(!ws||ws.readyState!==1)return false;
    try{ws.send('snapshot.request');return true;}catch{return false;}
  },[]);
  const [epoch,setEpoch]=useState(0);
  const [connection,setConnection]=useState<{roomId:string|null;status:LiveStatus}>({roomId:null,status:'idle'});
  const reconnect=useCallback(()=>setEpoch(n=>n+1),[]);
  useEffect(()=>{
    if(!roomId){setConnection({roomId:null,status:'idle'});return;}
    let disposed=false, foreground=AppState.currentState!=='background'&&AppState.currentState!=='inactive';
    let socket:WebSocket|null=null, attempts=0, lastHeard=0;
    let retry:ReturnType<typeof setTimeout>|null=null;
    let connectTimeout:ReturnType<typeof setTimeout>|null=null;
    let heartbeat:ReturnType<typeof setInterval>|null=null;
    const setStatus=(status:LiveStatus)=>{if(!disposed)setConnection(prev=>prev.roomId===roomId&&prev.status===status?prev:{roomId,status});};
    function clearTimers(){
      if(retry)clearTimeout(retry);retry=null;
      if(connectTimeout)clearTimeout(connectTimeout);connectTimeout=null;
      if(heartbeat)clearInterval(heartbeat);heartbeat=null;
    }
    function close(){
      clearTimers();
      const previous=socket;socket=null;if(socketRef.current===previous)socketRef.current=null;
      if(previous){
        previous.onopen=previous.onmessage=previous.onerror=previous.onclose=null;
        try{previous.close();}catch{}
      }
    }
    function schedule(reason="transport"){
      if(!disposed&&foreground)console.warn("[RaiseLive]",{event:"reconnect",reason});
      close();
      if(disposed||!foreground)return;
      setStatus('offline');
      retry=setTimeout(connect,retryDelay(attempts++,Math.random()));
    }
    function connect(){
      close();
      if(disposed||!foreground)return;
      setStatus('connecting');
      let ws:WebSocket;
      try{ws=roomSocket(roomId!,token);}catch{schedule();return;}
      socket=ws;socketRef.current=ws;lastHeard=Date.now();
      connectTimeout=setTimeout(()=>{if(socket===ws)schedule("connect-timeout");},CONNECT_MS);
      ws.onopen=()=>{
        if(socket!==ws)return;
        lastHeard=Date.now();
        // Wait for the authenticated initial snapshot before enabling actions.
        heartbeat=setInterval(()=>{
          if(socket!==ws)return;
          if(Date.now()-lastHeard>SILENCE_MS){schedule("heartbeat-timeout");return;}
          if(ws.readyState===1){try{ws.send('ping');}catch{schedule();}}
        },PING_MS);
      };
      ws.onmessage=event=>{
        if(socket!==ws||typeof event.data!=='string')return;
        if(event.data==='pong'){lastHeard=Date.now();return;}
        try{
          const data=JSON.parse(event.data);
          if(data?.type==='voice.roster'||data?.type==='voice.signal'||data?.type==='voice.error'){
            lastHeard=Date.now();voiceHandler.current?.(data as VoiceMessage);return;
          }
          if(!isRoomSnapshot(data,roomId!))return;
          lastHeard=Date.now();attempts=0;
          if(connectTimeout){clearTimeout(connectTimeout);connectTimeout=null;}
          setStatus('online');
          handler.current(data as Snapshot<R,G>);
        }catch{/* malformed data cannot modify table state */}
      };
      ws.onerror=()=>{if(socket===ws)schedule('socket-error');};
      ws.onclose=event=>{
        if(socket!==ws)return;
        console.warn('[RaiseLive]',{event:'close',code:event.code});
        const terminal=terminalClose(event.code);
        if(terminal){
          close();setStatus(terminal);
          if(terminal==='idle')handler.current({type:'snapshot',room:null,game:null});
        }else schedule("socket-close");
      };
    }
    const sub=AppState.addEventListener('change',state=>{
      const next=state==='active';
      if(next===foreground)return;
      foreground=next;
      if(!next){close();setStatus('paused');}
      else{attempts=0;connect();}
    });
    if(foreground)connect();else setStatus('paused');
    return()=>{disposed=true;sub.remove();close();};
  },[roomId,token,epoch]);
  return {status:connection.roomId===roomId?connection.status:roomId?'connecting':'idle',reconnect,sendVoice,requestSnapshot};
}
