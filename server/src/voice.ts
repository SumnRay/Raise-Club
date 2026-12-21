/** Only WebRTC negotiation data; never an audio/video transport. */
export type VoiceSignal =
  | {kind:'offer'|'answer';sdp:string}
  | {kind:'ice';candidate:{candidate:string;sdpMid:string|null;sdpMLineIndex:number|null}};
export type VoiceRequest = {type:'voice.join'|'voice.leave'} |
  {type:'voice.signal';to:string;signal:VoiceSignal};
const uuid=/^[a-f0-9-]{36}$/i;
export function parseVoice(message:string|ArrayBuffer):VoiceRequest|null {
  if(typeof message!=='string'||message.length>32000)return null;
  try {
    const d=JSON.parse(message);
    if(d?.type==='voice.join'||d?.type==='voice.leave')return {type:d.type};
    if(d?.type!=='voice.signal'||typeof d.to!=='string'||!uuid.test(d.to))return null;
    const s=d.signal;
    if((s?.kind==='offer'||s?.kind==='answer')&&typeof s.sdp==='string'&&s.sdp.length>0&&s.sdp.length<=24000)
      return {type:d.type,to:d.to,signal:{kind:s.kind,sdp:s.sdp}};
    const c=s?.candidate;
    if(s?.kind==='ice'&&typeof c?.candidate==='string'&&c.candidate.length>0&&c.candidate.length<=2000&&
      (c.sdpMid===null||(typeof c.sdpMid==='string'&&c.sdpMid.length<=64))&&
      (c.sdpMLineIndex===null||(Number.isInteger(c.sdpMLineIndex)&&c.sdpMLineIndex>=0&&c.sdpMLineIndex<=8)))
      return {type:d.type,to:d.to,signal:{kind:'ice',candidate:{candidate:c.candidate,sdpMid:c.sdpMid,sdpMLineIndex:c.sdpMLineIndex}}};
  }catch{}
  return null;
}
