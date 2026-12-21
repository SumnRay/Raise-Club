const test=require('node:test');
const assert=require('node:assert/strict');
const {VoiceCall}=require('../voiceCore.ts');
const {mergeConfig,versions}=require('../scripts/enable-voice.cjs');
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(id){
  const events=[],peers=[],track={enabled:true,stopped:false,stop(){this.stopped=true;}};
  const stream={getAudioTracks:()=>[track],getTracks:()=>[track]};
  let mic=0,state;
  const native={microphone:async()=>{mic++;return stream;},description:value=>value,ice:value=>value,
    peer(){
      const handlers={};
      const peer={localDescription:null,remoteDescription:null,tracks:[],candidates:[],closed:false,
        addTrack(t,s){this.tracks.push([t,s]);},
        addEventListener(type,cb){handlers[type]=cb;},
        createOffer:async()=>({type:'offer',sdp:'offer-'+id}),
        createAnswer:async()=>({type:'answer',sdp:'answer-'+id}),
        async setLocalDescription(d){this.localDescription=d;},
        async setRemoteDescription(d){this.remoteDescription=d;},
        async addIceCandidate(c){assert.ok(this.remoteDescription);this.candidates.push(c);},
        emit(type,event={}){handlers[type]?.(event);},
        close(){this.closed=true;}
      };
      peers.push(peer);return peer;
    }
  };
  const call=new VoiceCall(native,msg=>{events.push(msg);return true;},s=>{state=s;});
  return {call,events,peers,track,native,get mic(){return mic;},get state(){return state;}};
}
const roster=(self,ids)=>({type:'voice.roster',self,peers:ids.map(id=>({id,userId:id}))});
test('voice never requests mic until explicitly joined, then supports mute and cleanup',async()=>{
  const a=fixture('a');assert.equal(a.mic,0);
  await a.call.join();assert.equal(a.mic,1);assert.deepEqual(a.events,[{type:'voice.join'}]);assert.equal(a.state.phase,'joining');
  a.call.receive(roster('a',['a','b']));await flush();
  assert.equal(a.state.phase,'joined');assert.equal(a.state.members,2);assert.equal(a.peers.length,1);
  a.call.toggleMute();assert.equal(a.track.enabled,false);
  a.call.toggleMute();assert.equal(a.track.enabled,true);
  a.peers[0].connectionState='connected';a.peers[0].emit('connectionstatechange');assert.equal(a.state.connected,1);
  a.call.hangup();assert.equal(a.track.stopped,true);assert.equal(a.peers[0].closed,true);assert.equal(a.state.phase,'idle');assert.equal(a.events.at(-1).type,'voice.leave');
});
test('one offerer, early ICE queued, answer, and peer leaves without stopping local mic',async()=>{
  const a=fixture('a'),b=fixture('b');await a.call.join();await b.call.join();
  a.call.receive(roster('a',['a','b']));b.call.receive(roster('b',['a','b']));await flush();
  const offer=a.events.find(m=>m.signal?.kind==='offer');assert.ok(offer);assert.ok(!b.events.find(m=>m.signal?.kind==='offer'));
  const early={kind:'ice',candidate:{candidate:'candidate:1',sdpMid:'0',sdpMLineIndex:0}};
  b.call.receive({type:'voice.signal',from:'a',signal:early});await flush();assert.equal(b.peers[0].candidates.length,0);
  b.call.receive({type:'voice.signal',from:'a',signal:offer.signal});await flush();
  assert.equal(b.peers[0].candidates.length,1);const answer=b.events.find(m=>m.signal?.kind==='answer');
  a.call.receive({type:'voice.signal',from:'b',signal:answer.signal});await flush();assert.equal(a.peers[0].remoteDescription.type,'answer');
  a.call.receive(roster('a',['a']));assert.ok(a.peers[0].closed);assert.equal(a.track.stopped,false);assert.equal(a.state.members,1);
  a.call.hangup();b.call.hangup();
});
test('late microphone permission after leaving stops the stream without sending join',async()=>{
  let resolve;const track={enabled:true,stopped:false,stop(){this.stopped=true;}};
  const calls=[];const voice=new VoiceCall({microphone:()=>new Promise(r=>resolve=r)},m=>{calls.push(m);return true;},()=>{});
  const pending=voice.join();voice.hangup();resolve({getAudioTracks:()=>[track],getTracks:()=>[track]});await pending;
  assert.ok(track.stopped);assert.equal(calls.length,0);
});
test('no native dependency or connection failure keeps poker available',async()=>{
  let state;const stub=new VoiceCall(null,()=>{throw Error('must not send');},s=>{state=s;});
  assert.equal(stub.available,false);await stub.join();assert.equal(state,undefined);
  const a=fixture('a');await a.call.join();a.call.receive({type:'voice.error',message:'Нет доступа'});
  assert.equal(a.state.phase,'idle');assert.equal(a.state.error,'Нет доступа');assert.ok(a.track.stopped);
});
test('native Expo config merges without overwriting existing IDs and is idempotent',()=>{
  const input={expo:{name:'Raise Club',plugins:['expo-secure-store'],android:{package:'club.raise',permissions:['INTERNET']},ios:{bundleIdentifier:'club.raise',infoPlist:{ExistingKey:true}}}};
  const result=mergeConfig(input);
  assert.equal(result.expo.android.package,'club.raise');
  assert.equal(result.expo.ios.bundleIdentifier,'club.raise');
  assert.ok(result.expo.ios.infoPlist.ExistingKey);
  assert.ok(result.expo.android.permissions.includes('android.permission.RECORD_AUDIO'));
  assert.ok(result.expo.plugins.includes('@config-plugins/react-native-webrtc'));
  assert.deepEqual(mergeConfig(result),result);assert.equal(input.expo.plugins.length,1);
  assert.deepEqual(versions[54],['124.0.6','13.0.0']);
});

test('speaker defaults on only after joining, can be toggled, and releases on hangup',async()=>{
  const a=fixture('a'),routes=[];
  a.native.setSpeaker=async enabled=>{routes.push(enabled);return true;};
  a.native.releaseAudio=async()=>{routes.push('release');};
  assert.equal(a.call.speakerAvailable,true);assert.deepEqual(routes,[]);
  await a.call.join();await flush();
  assert.deepEqual(routes,[true]);assert.equal(a.state.speaker,true);
  a.call.receive(roster('a',['a','b']));await flush();
  a.call.toggleSpeaker();await flush();assert.deepEqual(routes,[true,false]);assert.equal(a.state.speaker,false);
  a.call.toggleSpeaker();await flush();assert.equal(routes.at(-1),true);
  a.call.hangup();await flush();assert.equal(routes.at(-1),'release');assert.equal(a.track.stopped,true);
});
test('late native speaker application cannot reopen a finished call; restore runs after route call',async()=>{
  const a=fixture('a'),routes=[];let resolve;
  a.native.setSpeaker=async enabled=>{routes.push(enabled);await new Promise(r=>resolve=r);return true;};
  a.native.releaseAudio=async()=>{routes.push('release');};
  await a.call.join();await flush();a.call.hangup();resolve();await flush();
  assert.deepEqual(routes,[true,'release']);assert.equal(a.state.phase,'idle');assert.equal(a.track.stopped,true);
});
test('a missing speaker module preserves call operation, and failed route does not hang up',async()=>{
  const a=fixture('a');
  assert.equal(a.call.speakerAvailable,false);
  a.native.setSpeaker=async()=>false;
  await a.call.join();a.call.receive(roster('a',['a']));await flush();
  assert.equal(a.state.phase,'joined');assert.ok(a.state.routeError.length>0);
  assert.ok(!a.track.stopped);a.call.hangup();
});
