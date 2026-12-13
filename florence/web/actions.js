// Space chained transcription, routing, ranking and playback without bypassing
// the server's per-session budget. Aborted waiters never reach a provider.
export function providerQueue(interval=850) {
  let next=0, tail=Promise.resolve();
  return (signal)=>{
    const wait=tail.then(async()=>{
      signal.throwIfAborted();
      const remaining=next-performance.now();
      if(remaining>0) await new Promise((resolve,reject)=>{
        const cancel=()=>{clearTimeout(timer);reject(signal.reason);};
        const timer=setTimeout(()=>{signal.removeEventListener('abort',cancel);resolve();},remaining);
        signal.addEventListener('abort',cancel,{once:true});
      });
      signal.throwIfAborted();
      next=performance.now()+interval;
    });
    tail=wait.catch(()=>{});
    return wait;
  };
}

/**
 * A scoped catalog of permitted UI actions. Only application code registers
 * handlers. Neither a recognizer nor text can provide routes, selectors or code.
 * @typedef {{type:string,[key:string]:string}} Action
 * @typedef {{valid:(a:Action)=>boolean,run:(a:Action,source:string)=>boolean|void,manualOnly?:boolean}} Handler
 */
export function createActions({current, onStep=()=>{}}) {
  const handlers = new Map();
  let closed = false;
  function register(name, handler) {
    if (closed || typeof name !== 'string' || !/^[a-z]+(?:\.[a-z]+)+$/.test(name)
        || handlers.has(name) || typeof handler?.run !== 'function' || typeof handler.valid !== 'function') {
      throw new TypeError('Invalid or duplicate action.');
    }
    handlers.set(name, Object.freeze({...handler}));
    return () => handlers.delete(name);
  }
  function dispatch(input, source='voice') {
    if (closed || !current() || !['voice','manual'].includes(source)
        || !input || Object.getPrototypeOf(input)!==Object.prototype) return false;
    const action = Object.freeze({...input});
    const handler = handlers.get(action.type);
    if (!handler || (handler.manualOnly && source !== 'manual') || !handler.valid(action)) return false;
    if (handler.run(action,source) === false) return false;
    // Only signal the operation name. Text, addresses and context stay in the view.
    onStep(action.type,source);
    return true;
  }
  return {register, dispatch, cancel(){ closed=true;handlers.clear(); }};
}
