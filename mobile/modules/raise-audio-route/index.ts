import {requireOptionalNativeModule} from 'expo-modules-core';
export type AudioRoute={setSpeaker(enabled:boolean):Promise<boolean>;release():Promise<void>};
export function getAudioRoute():AudioRoute|null{
  try{return requireOptionalNativeModule('RaiseAudioRoute') as unknown as AudioRoute|null;}catch{return null;}
}
