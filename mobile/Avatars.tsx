import React from 'react';
import { Image, StyleSheet, Text, View, type ImageSourcePropType } from 'react-native';
import { MotionPressable } from './Motion';
import { theme } from './theme';
export const AVATAR_COUNT=7;
const IMAGES:ImageSourcePropType[]=[
  require('./assets/avatars/avatar_01.jpg'),
  require('./assets/avatars/avatar_02.jpg'),
  require('./assets/avatars/avatar_03.jpg'),
  require('./assets/avatars/avatar_04.jpg'),
  require('./assets/avatars/avatar_05.jpg'),
  require('./assets/avatars/avatar_06.jpg'),
  require('./assets/avatars/avatar_07.jpg'),
];
const {colors}=theme;
export function normalizeAvatar(id:unknown){return typeof id==='number'&&Number.isInteger(id)&&id>=0&&id<AVATAR_COUNT?id:0;}
export function Avatar({name,id,size=42}:{name:string;id:number;size?:number}){
  return <View accessible accessibilityLabel={'Аватар '+name} style={[styles.avatar,{width:size,height:size,borderRadius:size/2}]}>
    <Image source={IMAGES[normalizeAvatar(id)]} accessible={false} resizeMode="cover" fadeDuration={0} style={{width:'100%',height:'100%'}}/>
  </View>;
}
export function AvatarPicker({chosen,onChoose,disabled}:{chosen:number;onChoose:(id:number)=>void;disabled:boolean}){
  return <View style={styles.grid}>
    {IMAGES.map((_,id)=><MotionPressable key={id} accessibilityRole="radio" accessibilityLabel={'Аватар '+(id+1)}
      accessibilityState={{checked:chosen===id,disabled}} disabled={disabled} onPress={()=>onChoose(id)}
      style={[styles.option,chosen===id&&styles.selected]}>
      <Avatar name={'№ '+(id+1)} id={id} size={72}/>
      <Text style={[styles.optionText,chosen===id&&{color:colors.gold}]}>{chosen===id?'Выбран':'№ '+(id+1)}</Text>
    </MotionPressable>)}
  </View>;
}
const styles=StyleSheet.create({
  avatar:{borderWidth:1,borderColor:colors.gold,overflow:'hidden',backgroundColor:colors.surface},
  grid:{flexDirection:'row',flexWrap:'wrap',justifyContent:'center',gap:10},
  option:{width:94,minHeight:104,padding:7,borderWidth:1,borderColor:colors.line,borderRadius:8,alignItems:'center',justifyContent:'center',gap:5},
  selected:{borderColor:colors.gold,backgroundColor:'#192F21'},
  optionText:{fontSize:12,color:colors.muted,fontWeight:'600'},
});
