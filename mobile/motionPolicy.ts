/** Visual-only timings: nothing here schedules a server or player action. */
export const ENTER_MS=260;
export const SCREEN_MS=230;
export const PRESS_IN_MS=90;
export const PRESS_OUT_MS=180;
export const PULSE_UP_MS=110;
export const PULSE_DOWN_MS=230;
// Nonlinear keyframes give the slide a gentle start and a cushioned landing.
// Flat tails keep the card stationary while its face turns.
export const TRAVEL={times:[0,.08,.18,.30,.42,.52,.62,1],remaining:[1,.97,.82,.54,.25,.07,0,0]} as const;
export const FLIP={times:[0,.62,.68,.74,.80,.90,1],scale:[1,1,.76,.045,.58,.94,1]} as const;
export const FACE={times:[0,.739,.74,1],visible:[0,0,1,1]} as const;
export function shouldPulse(previous:string|number|boolean,next:string|number|boolean,enabled:boolean,reduced:boolean){
  return previous!==next&&enabled&&!reduced;
}
