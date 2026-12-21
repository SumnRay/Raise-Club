import React from 'react';
import { Image, StyleSheet, Text, View, type ImageSourcePropType } from 'react-native';
import { cardInfo, cardHeight, type Suit } from './cardLayout';

const suits: Record<Suit, {label: string; ink: string}> = {
  s: { label: 'пики', ink: '#171A20' },
  h: { label: 'червы', ink: '#C72439' },
  c: { label: 'трефы', ink: '#137A47' },
  d: { label: 'бубны', ink: '#8039C0' },
};
const art: Record<Suit, Record<string, ImageSourcePropType>> = {
  s: { A: require('./assets/cards/As.jpg'), J: require('./assets/cards/Js.jpg'), Q: require('./assets/cards/Qs.jpg'), K: require('./assets/cards/Ks.jpg') },
  h: { A: require('./assets/cards/Ah.jpg'), J: require('./assets/cards/Jh.jpg'), Q: require('./assets/cards/Qh.jpg'), K: require('./assets/cards/Kh.jpg') },
  c: { A: require('./assets/cards/Ac.jpg'), J: require('./assets/cards/Jc.jpg'), Q: require('./assets/cards/Qc.jpg'), K: require('./assets/cards/Kc.jpg') },
  d: { A: require('./assets/cards/Ad.jpg'), J: require('./assets/cards/Jd.jpg'), Q: require('./assets/cards/Qd.jpg'), K: require('./assets/cards/Kd.jpg') },
};
const numberFaces: Record<Suit, Record<string, ImageSourcePropType>> = {
  s: { '2': require('./assets/cards/2s.png'), '3': require('./assets/cards/3s.png'), '4': require('./assets/cards/4s.png'), '5': require('./assets/cards/5s.png'), '6': require('./assets/cards/6s.png'), '7': require('./assets/cards/7s.png'), '8': require('./assets/cards/8s.png'), '9': require('./assets/cards/9s.png'), 'T': require('./assets/cards/Ts.png') },
  h: { '2': require('./assets/cards/2h.png'), '3': require('./assets/cards/3h.png'), '4': require('./assets/cards/4h.png'), '5': require('./assets/cards/5h.png'), '6': require('./assets/cards/6h.png'), '7': require('./assets/cards/7h.png'), '8': require('./assets/cards/8h.png'), '9': require('./assets/cards/9h.png'), 'T': require('./assets/cards/Th.png') },
  c: { '2': require('./assets/cards/2c.png'), '3': require('./assets/cards/3c.png'), '4': require('./assets/cards/4c.png'), '5': require('./assets/cards/5c.png'), '6': require('./assets/cards/6c.png'), '7': require('./assets/cards/7c.png'), '8': require('./assets/cards/8c.png'), '9': require('./assets/cards/9c.png'), 'T': require('./assets/cards/Tc.png') },
  d: { '2': require('./assets/cards/2d.png'), '3': require('./assets/cards/3d.png'), '4': require('./assets/cards/4d.png'), '5': require('./assets/cards/5d.png'), '6': require('./assets/cards/6d.png'), '7': require('./assets/cards/7d.png'), '8': require('./assets/cards/8d.png'), '9': require('./assets/cards/9d.png'), 'T': require('./assets/cards/Td.png') },
};

export function PlayingCard({ card, width = 48 }: { card: string; width?: number }) {
  const info = cardInfo(card);
  if (!info) return <CardSlot width={width} />;
  const { rank, label, suit, illustrated } = info;
  const color = suits[suit];
  const height = cardHeight(width);
  return (
    <View accessible accessibilityLabel={label + ', ' + color.label}
      style={[styles.card, { width, height }, illustrated && {borderColor: color.ink}]}>
      <Image source={illustrated ? art[suit][rank] : numberFaces[suit][rank]}
        style={[StyleSheet.absoluteFillObject, {width:'100%', height:'100%'}]}
        resizeMode="stretch" accessible={false} fadeDuration={0} />
    </View>
  );
}

export function CardBack({ width }: { width: number }) {
  return (
    <View accessible={false} style={[styles.back, {width, height:cardHeight(width)}]}>
      <View style={styles.backInset}>
        <View style={[styles.backDiamond, {width:width*0.42,height:width*0.42}]} />
        <Text allowFontScaling={false} style={[styles.backLogo,{fontSize:Math.max(7,width*0.23)}]}>RC</Text>
      </View>
    </View>
  );
}

export function CardSlot({ width }: { width: number }) {
  return <View style={[styles.slot, { width, height: cardHeight(width) }]} />;
}
const styles = StyleSheet.create({
  card: { backgroundColor:'#FFFFFF', borderRadius:3, borderWidth:1, borderColor:'#D8D6CF', overflow:'hidden' },
  back: { backgroundColor:'#102D20',borderColor:'#D6BD80',borderWidth:1,borderRadius:3,padding:2 },
  backInset: { flex:1,borderWidth:1,borderColor:'#9A8050',borderRadius:2,alignItems:'center',justifyContent:'center',backgroundColor:'#174B34' },
  backDiamond: { position:'absolute',borderWidth:1,borderColor:'#B99F65',transform:[{rotate:'45deg'}] },
  backLogo: { color:'#E8CF91',fontWeight:'800',includeFontPadding:false },
  slot: { backgroundColor:'#103626', borderColor:'#547965', borderWidth:1, borderRadius:3 },
});
