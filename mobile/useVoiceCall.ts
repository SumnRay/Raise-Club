import {useEffect,useRef,useState} from 'react';
import {AppState} from 'react-native';
import type {LiveStatus} from './livePolicy';
import {VoiceCall,type VoiceState,type VoiceRequest,type VoiceMessage} from './voiceCore';
import {getVoiceNative} from './voiceNative';

export function useVoiceCall(roomId:string|null,token:string,status:LiveStatus,send:(m:VoiceRequest)=>boolean){
  const [state,setState]=useState<VoiceState>({phase:'idle',muted:false,members:0,connected:0,error:'',speaker:true,routeError:''});
  const controller=useRef<VoiceCall|null>(null);
  const active=useRef(false);
  const transport=useRef(send);transport.current=send;
  if(!controller.current)controller.current=new VoiceCall(getVoiceNative(),m=>transport.current(m),value=>{if(active.current)setState(value);});
  const call=controller.current;
  useEffect(()=>{
    active.current=true;
    const sub=AppState.addEventListener('change',next=>{if(next==='background')call.hangup(true);});
    return()=>{active.current=false;sub.remove();call.hangup(true);};
  },[call]);
  useEffect(()=>{call.hangup(true);},[roomId,token,call]);
  useEffect(()=>{if(status!=='online')call.hangup(false);},[status,call]);
  return { ...state,available:call.available,speakerAvailable:call.speakerAvailable,toggleSpeaker:()=>call.toggleSpeaker(),join:()=>{if(status==='online')void call.join();},leave:()=>call.hangup(true),mute:()=>call.toggleMute(),receive:(m:VoiceMessage)=>call.receive(m) };
}
export type VoiceView=ReturnType<typeof useVoiceCall>;
