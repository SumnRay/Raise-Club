import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
import { theme } from './theme';
import { Appear, MotionPressable } from './Motion';
import { raiseRange, clampRaise, potRaise, raiseAtFraction, raiseFraction, raiseMove, type Legal, type RaiseRange } from './raiseMath';

const { colors } = theme;
type Action = (move: string, amount?: number) => void;

function ActionButton({ label, onPress, disabled=false, tone='neutral', selected=false, small=false }: {
  label: string; onPress: () => void; disabled?: boolean; tone?: 'neutral'|'call'|'raise'|'fold'; selected?: boolean; small?: boolean;
}) {
  return <MotionPressable accessibilityRole="button" accessibilityState={{disabled, selected}} disabled={disabled}
    onPress={onPress} style={[styles.button, styles[tone], small && styles.small, selected && styles.selected]}>
    <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[styles.label, small && styles.smallLabel, tone==='raise' && {color:'#1B1A13'}]}>{label}</Text>
  </MotionPressable>;
}

function RaiseSlider({ value, range, step, disabled, onChange, onDrag }: {
  value:number; range:RaiseRange; step:number; disabled:boolean; onChange:(v:number)=>void; onDrag:(v:boolean)=>void;
}) {
  const [width, setWidth] = useState(0);
  const fraction = raiseFraction(value, range);
  const locked = disabled || range.min===range.max;
  function setFromTouch(event:GestureResponderEvent) {
    if (!locked && width>24) onChange(raiseAtFraction((event.nativeEvent.locationX-12)/(width-24),range));
  }
  useEffect(()=>()=>onDrag(false),[onDrag]);
  return <View style={styles.sliderRow}>
    <ActionButton label="−" onPress={()=>onChange(clampRaise(value-step,range))} disabled={locked||value<=range.min} small/>
    <View accessible accessibilityRole="adjustable" accessibilityLabel="Сумма повышения"
      accessibilityState={{disabled:locked}} accessibilityValue={{min:range.min,max:range.max,now:value}}
      accessibilityActions={[{name:'increment',label:'Увеличить'},{name:'decrement',label:'Уменьшить'}]}
      onAccessibilityAction={e=>{if (!locked) onChange(clampRaise(value+(e.nativeEvent.actionName==='increment'?step:-step),range));}}
      onLayout={e=>setWidth(e.nativeEvent.layout.width)}
      onStartShouldSetResponder={()=>!locked}
      onMoveShouldSetResponder={()=>!locked}
      onResponderGrant={e=>{onDrag(true);setFromTouch(e);}}
      onResponderMove={setFromTouch}
      onResponderRelease={()=>onDrag(false)}
      onResponderTerminate={()=>onDrag(false)}
      onResponderTerminationRequest={()=>false}
      style={[styles.trackTouch, locked && {opacity:0.55}]}>
      <View pointerEvents="none" style={styles.track}>
        <View style={[styles.trackFill,{width:`${fraction*100}%`}]}/>
      </View>
      <View pointerEvents="none" style={[styles.thumb,{left:Math.max(0,12+(width-24)*fraction-9)}]}/>
    </View>
    <ActionButton label="+" onPress={()=>onChange(clampRaise(value+step,range))} disabled={locked||value>=range.max} small/>
  </View>;
}

export function BetControls({ legal, street, pot, big, disabled, turnKey, onAction, onDrag }: {
  legal:Legal; street:number; pot:number; big:number; disabled:boolean; turnKey:string; onAction:Action; onDrag:(v:boolean)=>void;
}) {
  const range=raiseRange(legal);
  const verb=legal.call===0 && street===0 && legal.min===big ? 'Bet' : 'Raise';
  const callLabel=legal.call===0 ? 'Check' : (legal.max===street+legal.call ? 'All-in ' : 'Call ')+legal.call;
  const [open, setOpen]=useState(false);
  const [amount, setAmount]=useState(range?.min??0);
  const value=range ? clampRaise(amount,range) : 0;
  useEffect(()=>{
    setOpen(false);
    setAmount(range?.min??0);
    onDrag(false);
  },[turnKey,legal.min,legal.max,legal.canRaise,onDrag]);
  function confirm() {
    const move=raiseMove(value,legal);
    if (!disabled && move) {
      onDrag(false);
      setOpen(false);
      onAction(move.move,move.amount);
    }
  }
  if (!open || !range) return <Appear key="action-row" style={styles.row}>
    <ActionButton label="Fold" tone="fold" disabled={disabled} onPress={()=>onAction('fold')}/>
    <ActionButton label={callLabel} tone="call" disabled={disabled} onPress={()=>onAction(legal.call?'call':'check')}/>
    <ActionButton label={range?.short?'All-in':verb} tone="raise" disabled={disabled||!range} onPress={()=>{if(range){setAmount(range.min);setOpen(true);}}}/>
  </Appear>;
  return <Appear key="raise-panel" style={styles.panel}>
    <View style={styles.amountRow}>
      <Text style={styles.caption}>{range.short?'Неполный рейз · All-in': verb+' до'}</Text>
      <Text style={styles.amount} accessibilityLiveRegion="polite">{value.toLocaleString('ru-RU')}</Text>
    </View>
    {!range.short && range.min!==range.max ? <>
      <View style={styles.row}>
        {[
          {label:'Min',value:range.min},
          {label:'½ банка',value:potRaise(legal,street,pot,0.5)??range.min},
          {label:'Банк',value:potRaise(legal,street,pot,1)??range.min},
          {label:'All-in',value:range.max}
        ].map((preset,index)=><ActionButton key={index} label={preset.label} small disabled={disabled} selected={value===preset.value} onPress={()=>setAmount(preset.value)}/>)}
      </View>
      <RaiseSlider value={value} range={range} step={Math.max(1,big)} disabled={disabled} onChange={setAmount} onDrag={onDrag}/>
    </> : null}
    <View style={styles.row}>
      <ActionButton label="Отмена" onPress={()=>{setOpen(false);onDrag(false);}}/>
      <ActionButton label={value===range.max?'All-in '+value:verb+' '+value} tone="raise" disabled={disabled} onPress={confirm}/>
    </View>
  </Appear>;
}
const styles=StyleSheet.create({
  row:{flexDirection:'row',gap:4,alignItems:'stretch'},
  panel:{gap:4,padding:5,borderWidth:1,borderColor:'#6C5B36',borderRadius:6,backgroundColor:'#101C16'},
  button:{flex:1,minWidth:0,minHeight:38,borderRadius:5,borderWidth:1,paddingHorizontal:3,paddingVertical:4,alignItems:'center',justifyContent:'center'},
  neutral:{backgroundColor:'#182920',borderColor:'#3F5144'},
  fold:{backgroundColor:'#35292B',borderColor:'#66474A'},
  call:{backgroundColor:'#1B5039',borderColor:'#47765B'},
  raise:{backgroundColor:'#C5A568',borderColor:'#DBBD83'},
  selected:{borderColor:'#E0C18A',backgroundColor:'#354238'},
  small:{minHeight:30,paddingHorizontal:2,paddingVertical:3},
  label:{fontSize:12,fontWeight:'700',color:colors.text,includeFontPadding:false},
  smallLabel:{fontSize:10},
  amountRow:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:4,paddingHorizontal:2},
  caption:{fontSize:11,color:colors.muted,flexShrink:1},
  amount:{fontSize:18,fontWeight:'800',color:colors.gold,fontVariant:['tabular-nums']},
  sliderRow:{flexDirection:'row',alignItems:'center',gap:3},
  trackTouch:{flex:4,height:32,justifyContent:'center',position:'relative'},
  track:{height:4,marginHorizontal:12,borderRadius:2,backgroundColor:'#435349',overflow:'hidden'},
  trackFill:{height:4,backgroundColor:'#C5A568',borderRadius:2},
  thumb:{position:'absolute',top:7,width:18,height:18,borderRadius:9,backgroundColor:'#E1C28A',borderWidth:1,borderColor:'#F7E4B9'},
});
