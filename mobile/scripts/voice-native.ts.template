import { NativeModules, Platform, PermissionsAndroid, TurboModuleRegistry } from 'react-native';
import type { VoiceNative } from './voiceCore';
import {getAudioRoute} from './modules/raise-audio-route';

export function getVoiceNative():VoiceNative|null {
  // Expo Go deliberately has no native WebRTC module. Avoid loading it there.
  if(Platform.OS!=='android'&&Platform.OS!=='ios')return null;
  try {
    if(!NativeModules.WebRTCModule&&!TurboModuleRegistry.get('WebRTCModule'))return null;
    const rtc=require('react-native-webrtc');
    const audio=getAudioRoute();
    return {
      ...(audio?{setSpeaker:(enabled:boolean)=>audio.setSpeaker(enabled),releaseAudio:()=>audio.release()}:{}),
      async microphone(){
        if(Platform.OS==='android'){
          const permission=await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
          if(permission!==PermissionsAndroid.RESULTS.GRANTED)throw Error('Разрешите доступ к микрофону.');
        }
        return rtc.mediaDevices.getUserMedia({audio:true,video:false});
      },
      peer(){
        // STUN only: no media relay, no credentials in the client bundle.
        return new rtc.RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});
      },
      description(value){return new rtc.RTCSessionDescription(value);},
      ice(value){return new rtc.RTCIceCandidate(value);}
    };
  }catch{return null;}
}
