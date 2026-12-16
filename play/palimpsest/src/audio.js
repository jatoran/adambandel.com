import { log } from './diagnostics.js';
export class Ambience {
  constructor(){this.enabled=false;this.context=null;this.gain=null;}
  async toggle(){
    if(!this.context){const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)throw new Error('This browser does not support synthesized ambience.');this.context=new Audio();this.gain=this.context.createGain();this.gain.gain.value=0;this.gain.connect(this.context.destination);
      for(const [frequency,volume] of [[55,.25],[82.4,.08],[110,.045]]){const osc=this.context.createOscillator();const level=this.context.createGain();osc.type='sine';osc.frequency.value=frequency;level.gain.value=volume;osc.connect(level);level.connect(this.gain);osc.start();}
    }
    await this.context.resume();this.enabled=!this.enabled;this.gain.gain.setTargetAtTime(this.enabled?.14:0,this.context.currentTime,.6);log('audio.toggled',{enabled:this.enabled});return this.enabled;
  }
  async suspend(hidden){if(!this.context)return;if(hidden)await this.context.suspend();else if(this.enabled)await this.context.resume();}
  chime(){if(!this.enabled||!this.context)return;const now=this.context.currentTime;for(const [i,hz] of [440,554.37,659.25].entries()){const o=this.context.createOscillator(),g=this.context.createGain();o.frequency.value=hz;g.gain.setValueAtTime(0,now+i*.12);g.gain.linearRampToValueAtTime(.035,now+i*.12+.025);g.gain.exponentialRampToValueAtTime(.001,now+i*.12+.8);o.connect(g);g.connect(this.context.destination);o.start(now+i*.12);o.stop(now+i*.12+.9);}}
}
