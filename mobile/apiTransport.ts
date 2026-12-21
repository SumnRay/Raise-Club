export type ErrorKind='configuration'|'network'|'timeout'|'http'|'invalid_response';
export class ApiError extends Error {
  readonly status:number;
  readonly kind:ErrorKind;
  readonly uncertain:boolean;
  constructor(message:string,status:number,kind:ErrorKind='http',uncertain=false){
    super(message);this.name='ApiError';this.status=status;this.kind=kind;this.uncertain=uncertain;
  }
}
type Method='GET'|'POST';
type FetchResponse={status:number;ok:boolean;text():Promise<string>};
type Fetcher=(url:string,options:RequestInit)=>Promise<FetchResponse>;
type Trace={method:Method;path:string;kind:ErrorKind;status:number;attempt:number;elapsedMs:number;host:string};
const retryable=(e:ApiError)=>e.kind==='timeout'||e.kind==='network'||[502,503,504].includes(e.status);
export function createApiTransport(base:string,options:{
  fetcher?:Fetcher;timeoutMs?:number;delay?:(ms:number)=>Promise<void>;trace?:(v:Trace)=>void;
}={}){
  const origin=base.trim().replace(/\/+$/,'');
  const fetcher=options.fetcher??((url,params)=>fetch(url,params));
  const timeoutMs=options.timeoutMs??15000;
  const delay=options.delay??(ms=>new Promise<void>(resolve=>setTimeout(resolve,ms)));
  const trace=options.trace??(data=>console.warn('[RaiseAPI]',data));
  // Cloudflare uses ordinary HTTPS DNS hosts. Avoid relying on RN's URL getters.
  const host=/^https:\/\/([a-z0-9.-]+(?::[0-9]{1,5})?)(?:\/[^?#]*)?$/i.exec(origin)?.[1]??'';
  return async function request<T>(path:string,method:Method='GET',body?:object,token?:string):Promise<T>{
    if(!host)throw new ApiError('Укажите HTTPS-адрес Worker в mobile/.env.',0,'configuration');
    const safePath=path.split('?')[0]; // Never log tokens, query parameters, passwords, response bodies.
    for(let attempt=1;attempt<=(method==='GET'?2:1);attempt++){
      const started=Date.now(),controller=new AbortController();
      let timedOut=false;
      const timer=setTimeout(()=>{timedOut=true;controller.abort();},timeoutMs);
      try{
        const res=await fetcher(origin+path,{
          method,signal:controller.signal,
          headers:{Accept:'application/json',...(body?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{})},
          ...(body?{body:JSON.stringify(body)}:{})
        });
        // Do not swallow aborted body reads as malformed JSON.
        const raw=await res.text();
        let data:any=null;
        try{data=JSON.parse(raw);}catch{}
        if(!res.ok){
          const msg=typeof data?.error==='string'&&data.error.length<=240?data.error:`Сервер вернул HTTP ${res.status}.`;
          throw new ApiError(msg,res.status,'http',method==='POST'&&(res.status>=500||res.status===408));
        }
        if(!data||data.success!==true){
          if(data?.success===false&&typeof data.error==='string'&&data.error.length<=240)throw new ApiError(data.error,res.status,'http');
          throw new ApiError('Сервер прислал некорректный ответ.',res.status,'invalid_response',method==='POST');
        }
        return data as T;
      }catch(raw){
        const err=raw instanceof ApiError?raw:timedOut
          ?new ApiError(`Сервер не ответил за ${Math.round(timeoutMs/1000)} с.`,0,'timeout',method==='POST')
          :new ApiError('Не удалось установить HTTP-соединение с сервером.',0,'network',method==='POST');
        trace({method,path:safePath,kind:err.kind,status:err.status,attempt,elapsedMs:Date.now()-started,host});
        if(method==='GET'&&attempt===1&&retryable(err)){clearTimeout(timer);await delay(600);continue;}
        if(err.uncertain)throw new ApiError(err.message+' Результат операции неизвестен: проверьте состояние перед повтором.',err.status,err.kind,true);
        throw err;
      }finally{clearTimeout(timer);}
    }
    throw new ApiError('Не удалось получить ответ сервера.',0,'network');
  };
}
