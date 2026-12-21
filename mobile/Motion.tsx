import React,{createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {Animated,Easing,Pressable,type PressableProps,type StyleProp,type ViewStyle} from 'react-native';
import {useReduceMotion} from './DealRow';
import {ENTER_MS,SCREEN_MS,PRESS_IN_MS,PRESS_OUT_MS,PULSE_UP_MS,PULSE_DOWN_MS,shouldPulse} from './motionPolicy';

const MotionContext=createContext(true);
const AnimatedPressable=Animated.createAnimatedComponent(Pressable);
export function MotionProvider({children}:{children:ReactNode}){
  const reduced=useReduceMotion();
  return <MotionContext.Provider value={reduced}>{children}</MotionContext.Provider>;
}
export function useMotionReduced(){return useContext(MotionContext);}

/** One entrance per mounted element; no fade/replay on incoming room snapshots. */
export function Appear({children,delay=0,style,variant='content'}:{children:ReactNode;delay?:number;style?:StyleProp<ViewStyle>;variant?:'screen'|'content'}){
  const reduced=useMotionReduced();
  const [value]=useState(()=>new Animated.Value(reduced?1:0));
  const finished=useRef(reduced);
  useEffect(()=>{
    if(reduced||finished.current){finished.current=true;value.setValue(1);return;}
    const animation=Animated.timing(value,{toValue:1,duration:variant==='screen'?SCREEN_MS:ENTER_MS,delay,easing:Easing.out(Easing.cubic),useNativeDriver:true,isInteraction:false});
    animation.start(({finished:done})=>{if(done)finished.current=true;});
    return()=>animation.stop();
  },[reduced,value,delay,variant]);
  // Use the exact same host type even when system accessibility changes.
  return <Animated.View style={[style,!reduced&&{opacity:value,transform:[{translateY:value.interpolate({inputRange:[0,1],outputRange:[variant==='screen'?3:8,0]})}]}]}>{children}</Animated.View>;
}

/** Press changes only presentation; action and hit target are never delayed. */
export function MotionPressable({style,disabled,onPressIn,onPressOut,pressScale=.97,...props}:Omit<PressableProps,'style'>&{style?:StyleProp<ViewStyle>;pressScale?:number}){
  const reduced=useMotionReduced();
  const [amount]=useState(()=>new Animated.Value(0));
  const animation=useRef<Animated.CompositeAnimation|null>(null);
  useEffect(()=>{
    animation.current?.stop();
    amount.setValue(0);
    return()=>animation.current?.stop();
  },[disabled,reduced,amount]);
  function animate(toValue:number){
    animation.current?.stop();
    if(reduced||disabled){amount.setValue(0);return;}
    animation.current=Animated.timing(amount,{toValue,duration:toValue?PRESS_IN_MS:PRESS_OUT_MS,easing:Easing.out(Easing.cubic),useNativeDriver:true,isInteraction:false});
    animation.current.start();
  }
  return <AnimatedPressable {...props} disabled={disabled} onPressIn={e=>{animate(1);onPressIn?.(e);}} onPressOut={e=>{animate(0);onPressOut?.(e);}}
    style={[style,disabled?{opacity:.48}:reduced?null:{opacity:amount.interpolate({inputRange:[0,1],outputRange:[1,.84]}),transform:[{scale:amount.interpolate({inputRange:[0,1],outputRange:[1,pressScale]})}]}]}/>;
}

/** One short pulse per semantic value change; never an infinite loop. */
export function useValuePulse(trigger:string|number|boolean,enabled=true,peak=1.045){
  const reduced=useMotionReduced();
  const previous=useRef(trigger);
  const [value]=useState(()=>new Animated.Value(0));
  useEffect(()=>{
    const animate=shouldPulse(previous.current,trigger,enabled,reduced);
    previous.current=trigger;
    value.setValue(0);
    if(!animate)return;
    const pulse=Animated.sequence([
      Animated.timing(value,{toValue:1,duration:PULSE_UP_MS,easing:Easing.out(Easing.quad),useNativeDriver:true,isInteraction:false}),
      Animated.timing(value,{toValue:0,duration:PULSE_DOWN_MS,easing:Easing.out(Easing.cubic),useNativeDriver:true,isInteraction:false}),
    ]);
    pulse.start();
    return()=>pulse.stop();
  },[trigger,enabled,reduced,value]);
  return value.interpolate({inputRange:[0,1],outputRange:[1,peak]});
}
