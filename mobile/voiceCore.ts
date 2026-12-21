type Signal={kind:'offer'|'answer';sdp:string}|{kind:'ice';candidate:{candidate:string;sdpMid:string|null;sdpMLineIndex:number|null}};
type PeerInfo={id:string;userId:string};
export type VoiceMessage={type:'voice.roster';self:string;peers:PeerInfo[]}|{type:'voice.signal';from:string;signal:Signal}|{type:'voice.error';message:string};
export type VoiceRequest={type:'voice.join'|'voice.leave'}|{type:'voice.signal';to:string;signal:Signal};
type Track={enabled:boolean;stop():void};
type Stream={getAudioTracks():Track[];getTracks():Track[]};
type Description={type:'offer'|'answer';sdp:string};
type PeerConnection={
  addTrack(track:Track,stream:Stream):unknown;
  addEventListener(type:string,listener:(event:any)=>void):void;
  createOffer():Promise<Description>;createAnswer():Promise<Description>;
  setLocalDescription(description:any):Promise<void>;
  setRemoteDescription(description:any):Promise<void>;
  addIceCandidate(candidate:any):Promise<void>;
  localDescription?:Description|null;remoteDescription?:Description|null;
  connectionState?:string;iceConnectionState?:string;
  close():void;
};
export type VoiceNative={microphone():Promise<Stream>;peer():PeerConnection;description(value:Description):unknown;ice(value:Extract<Signal,{kind:'ice'}>['candidate']):unknown;setSpeaker?(enabled:boolean):Promise<boolean>;releaseAudio?():Promise<void>};
export type VoiceState={phase:'idle'|'joining'|'joined';muted:boolean;members:number;connected:number;error:string;speaker:boolean;routeError:string};
type Peer={pc:PeerConnection;queue:Promise<void>;pending:Extract<Signal,{kind:'ice'}>['candidate'][];connected:boolean;failed:boolean};
const initial=():VoiceState=>({phase:'idle',muted:false,members:0,connected:0,error:'',speaker:true,routeError:''});

/** A single explicit opt-in audio session. Generation invalidates late native promises. */
export class VoiceCall {
  private stream:Stream|null=null;
  private self:string|null=null;
  private peers=new Map<string,Peer>();
  private generation=0;
  private routeQueue:Promise<void>=Promise.resolve();
  private routeTimer:ReturnType<typeof setTimeout>|null=null;
  private acknowledged=false;
  private timer:ReturnType<typeof setTimeout>|null=null;
  private state=initial();
  private native:VoiceNative|null;
  private send:(message:VoiceRequest)=>boolean;
  private changed:(state:VoiceState)=>void;
  constructor(native:VoiceNative|null,send:(message:VoiceRequest)=>boolean,changed:(state:VoiceState)=>void){
    this.native=native;this.send=send;this.changed=changed;
  }
  get available(){return this.native!==null;}
  get speakerAvailable(){return !!this.native?.setSpeaker;}
  private applySpeaker(){
    if(!this.native?.setSpeaker||!this.stream)return;
    const gen=this.generation,enabled=this.state.speaker;
    this.routeQueue=this.routeQueue.then(async()=>{
      if(gen!==this.generation||!this.stream||enabled!==this.state.speaker)return;
      try{
        const applied=await this.native!.setSpeaker!(enabled);
        if(gen===this.generation&&enabled===this.state.speaker)this.update({routeError:applied?'':'Не удалось переключить аудиовыход. Попробуйте ещё раз.'});
      }catch{
        if(gen===this.generation&&enabled===this.state.speaker)this.update({routeError:'Не удалось переключить аудиовыход.'});
      }
    }).catch(()=>{});
  }
  private scheduleSpeaker(){
    if(!this.speakerAvailable)return;
    if(this.routeTimer)clearTimeout(this.routeTimer);
    const gen=this.generation;
    this.routeTimer=setTimeout(()=>{this.routeTimer=null;if(gen===this.generation)this.applySpeaker();},450);
  }
  toggleSpeaker(){
    if(this.state.phase!=='joined'||!this.stream||!this.speakerAvailable)return;
    this.update({speaker:!this.state.speaker,routeError:''});this.applySpeaker();
  }
  private update(patch:Partial<VoiceState>){
    this.state={...this.state,...patch};this.changed(this.state);
  }
  private clearTimer(){if(this.timer)clearTimeout(this.timer);this.timer=null;}
  private stop(stream:Stream|null){try{stream?.getTracks().forEach(track=>{try{track.stop();}catch{}});}catch{}}
  hangup(notify=true,error=''){
    const hadStream=!!this.stream;
    ++this.generation;this.clearTimer();
    if(this.routeTimer){clearTimeout(this.routeTimer);this.routeTimer=null;}
    if(notify&&this.acknowledged)this.send({type:'voice.leave'});
    this.acknowledged=false;this.self=null;
    for(const peer of this.peers.values()){try{peer.pc.close();}catch{}}
    this.peers.clear();this.stop(this.stream);this.stream=null;
    if(hadStream&&this.native?.releaseAudio)this.routeQueue=this.routeQueue.then(async()=>{try{await this.native!.releaseAudio!();}catch{}}).catch(()=>{});
    this.update({...initial(),error});
  }
  async join(){
    if(!this.native||this.state.phase!=='idle')return;
    const gen=++this.generation;this.update({...initial(),phase:'joining'});
    try{
      const stream=await this.native.microphone();
      if(gen!==this.generation){this.stop(stream);return;}
      if(!stream.getAudioTracks().length){this.stop(stream);throw Error('Микрофон недоступен.');}
      this.stream=stream;
      this.applySpeaker();
      if(!this.send({type:'voice.join'}))throw Error('Нет связи со столом.');
      this.acknowledged=true;
      this.timer=setTimeout(()=>{if(gen===this.generation&&!this.self)this.hangup(true,'Сервер не подтвердил звонок. Попробуйте снова.');},10000);
    }catch(e){if(gen===this.generation)this.hangup(true,e instanceof Error?e.message:'Микрофон недоступен.');}
  }
  toggleMute(){
    if(this.state.phase!=='joined'||!this.stream)return;
    const muted=!this.state.muted;
    this.stream.getAudioTracks().forEach(track=>{track.enabled=!muted;});
    this.update({muted});
  }
  private alive(id:string,peer:Peer,gen:number){return gen===this.generation&&this.peers.get(id)===peer;}
  private counts(){
    const peers=[...this.peers.values()];
    this.update({members:peers.length+1,connected:peers.filter(p=>p.connected).length,error:peers.some(p=>p.failed)?'Не удалось соединиться с одним из игроков. Возможно, потребуется TURN. Переподключитесь к звонку.':''});
  }
  private queue(id:string,peer:Peer,job:(gen:number)=>Promise<void>){
    const gen=this.generation;
    peer.queue=peer.queue.then(async()=>{if(this.alive(id,peer,gen))await job(gen);}).catch(()=>{
      if(this.alive(id,peer,gen)){peer.connected=false;peer.failed=true;this.counts();}
    });
  }
  private emit(id:string,peer:Peer,gen:number,signal:Signal){
    if(this.alive(id,peer,gen)&&!this.send({type:'voice.signal',to:id,signal}))throw Error('Сигналинг недоступен.');
  }
  private makePeer(id:string){
    const pc=this.native!.peer(),gen=this.generation;
    const peer:Peer={pc,queue:Promise.resolve(),pending:[],connected:false,failed:false};
    this.peers.set(id,peer);
    try{
      for(const track of this.stream!.getAudioTracks())pc.addTrack(track,this.stream!);
      pc.addEventListener('icecandidate',event=>{
        const c=event.candidate;
        if(!c||!this.alive(id,peer,gen))return;
        try{this.emit(id,peer,gen,{kind:'ice',candidate:{candidate:c.candidate,sdpMid:c.sdpMid??null,sdpMLineIndex:c.sdpMLineIndex??null}});}catch{peer.failed=true;this.counts();}
      });
      pc.addEventListener('track',()=>{if(this.alive(id,peer,gen))this.scheduleSpeaker();});
      const connection=()=>{
        if(!this.alive(id,peer,gen))return;
        const ice=pc.iceConnectionState, state=pc.connectionState,wasConnected=peer.connected;
        peer.connected=state==='connected'||ice==='connected'||ice==='completed';
        peer.failed=state==='failed'||ice==='failed'||state==='disconnected'||ice==='disconnected';
        if(peer.connected&&!wasConnected)this.scheduleSpeaker();
        this.counts();
      };
      pc.addEventListener('connectionstatechange',connection);
      pc.addEventListener('iceconnectionstatechange',connection);
      // One deterministic offerer avoids negotiation glare.
      if(this.self!<id)this.queue(id,peer,async(current)=>{
        const offer=await pc.createOffer();if(!this.alive(id,peer,current))return;
        await pc.setLocalDescription(offer);if(!this.alive(id,peer,current))return;
        this.emit(id,peer,current,{kind:'offer',sdp:pc.localDescription?.sdp??offer.sdp});
      });
      return peer;
    }catch(e){this.peers.delete(id);try{pc.close();}catch{};throw e;}
  }
  receive(message:VoiceMessage){
    if(!this.acknowledged||!this.stream)return;
    if(message.type==='voice.error'){this.hangup(true,message.message);return;}
    if(message.type==='voice.roster'){
      if(!message.peers.some(p=>p.id===message.self)||message.peers.length>6)return;
      if(this.self&&this.self!==message.self){this.hangup(true,'Голосовая сессия изменилась.');return;}
      this.self=message.self;this.clearTimer();
      const others=new Set(message.peers.filter(p=>p.id!==this.self).map(p=>p.id));
      for(const [id,p] of this.peers){if(!others.has(id)){this.peers.delete(id);try{p.pc.close();}catch{}}}
      try{for(const id of others){if(!this.peers.has(id))this.makePeer(id);}}
      catch{this.hangup(true,'Не удалось создать голосовое соединение.');return;}
      this.update({phase:'joined'});this.counts();return;
    }
    if(message.type!=='voice.signal'||!this.self)return;
    const {from,signal}=message,peer=this.peers.get(from);
    if(!peer)return;
    this.queue(from,peer,async(gen)=>{
      const pc=peer.pc,native=this.native!;
      if(signal.kind==='ice'){
        if(!pc.remoteDescription){if(peer.pending.length<128)peer.pending.push(signal.candidate);}
        else await pc.addIceCandidate(native.ice(signal.candidate));
        return;
      }
      if(signal.kind==='offer' ? this.self!<from : this.self!>from)return;
      if(pc.remoteDescription)return; // Initial negotiation only; no repeated SDP.
      await pc.setRemoteDescription(native.description({type:signal.kind,sdp:signal.sdp}));
      if(!this.alive(from,peer,gen))return;
      for(const c of peer.pending.splice(0)){
        if(!this.alive(from,peer,gen))return;
        try{await pc.addIceCandidate(native.ice(c));}catch{/* an unusable candidate is not fatal */}
      }
      if(signal.kind==='offer'){
        const answer=await pc.createAnswer();if(!this.alive(from,peer,gen))return;
        await pc.setLocalDescription(answer);if(!this.alive(from,peer,gen))return;
        this.emit(from,peer,gen,{kind:'answer',sdp:pc.localDescription?.sdp??answer.sdp});
      }
    });
  }
}
