import{a as f}from"./OOOD4O5C.js";import{a as g}from"./BBHVA4E2.js";import{a as w}from"./74RFK3GX.js";import{a as b,b as m,c as p,i as v,j as n,q as k}from"./DBQBQTHX.js";var x=m`
          * {
            -webkit-tap-highlight-color: transparent;
          }

* {
  box-sizing: border-box;
}

:host {
  --_thumb-size: 48px;
  --_thumb-half: 24px;

  display: flex;
  align-items: center;
  justify-content: center;
  height: var(--_thumb-size);

  color: var(--element-neutral-color, #1a1a1a);
}

:host([hugcontainer]) {
  margin-left: -12px;
  margin-right: -12px;
}

.wrapper {
  flex: 1;
  height: var(--_thumb-size);
  position: relative;
}

.wrapper.disabled {
    cursor: not-allowed;
    pointer-events: none;
  }

.wrapper.disabled .track::after {
    background: var(--flat-disabled-background-color);
  }

.wrapper.disabled.enhanced .track {
    background: var(--indent-disabled-background-color);
  }

.wrapper.disabled.enhanced .track::after {
    background: var(--indent-disabled-background-color);
  }

.wrapper.disabled .interactive-track {
    background: var(--selected-disabled-background-color);
    border-color: var(--selected-disabled-background-color);
  }

.wrapper.disabled .thumb {
    background: var(--selected-disabled-background-color);
    border-color: var(--normal-disabled-border-color);
  }

.wrapper.disabled.enhanced .thumb {
    border-color: var(--selected-disabled-border-color);
    background: var(--container-background-color);
  }

.slider {
  position: absolute;
  -webkit-appearance: none;
  appearance: none;
  width: 100%;
  height: var(--_thumb-size);
  margin: 0;
  padding: 0;
  background: none;
}

.slider::-webkit-slider-container {
  position: absolute;
  margin: auto 0;
  top: 0;
  bottom: 0;
  left: 0;
  right: 0;
  height: 40px;
  border-radius: 6px;
  cursor: pointer;
}

.no-input :is(.slider::-webkit-slider-container) {
    cursor: default;
  }

.slider::-moz-range-track {
  position: absolute;
  margin: auto 0;
  top: 0;
  bottom: 0;
  left: 0;
  right: 0;
  height: 40px;
  border-radius: 6px;
  cursor: pointer;
  background: transparent;
  border: none;
}

.no-input :is(.slider::-moz-range-track) {
    cursor: default;
  }

.container-hover {
  position: absolute;
  left: calc(
    var(--_ratio, 0) * (100% - var(--_thumb-size)) + var(--_thumb-size)
  );
  top: 0;
  bottom: 0;
  right: 0;
  cursor: pointer;
}

.no-input .container-hover {
    cursor: default;
  }

.track {
  position: absolute;
  -webkit-appearance: none;
  appearance: none;
  margin: auto 0;
  padding: 0;
  top: 0;
  bottom: 0;
  left: 18px;
  right: 18px;
  height: 4px;
  border-radius: 6px;
  background: var(--border-outline-color);
}

.track::after {
    content: "";
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    right: 0;
    background: var(--flat-enabled-background-color);
    border-radius: 6px;
  }

.enhanced .track {
  height: 32px;
  background: var(--indent-enabled-background-color);
  border: 1px solid var(--indent-enabled-border-color);
}

.normal .track:has(~ .container-hover:hover)::after,
.normal .track:has(~ input:hover)::after {
  background: var(--flat-hover-background-color);
}

.enhanced .track:has(~ .container-hover:hover)::after,
.enhanced .track:has(~ input:hover)::after {
  background-color: var(--indent-hover-background-color);
  border-color: var(--indent-hover-border-color);
}

.normal .track:has(~ .container-hover:active)::after,
.normal .track:has(~ input:active)::after {
  background: var(--flat-pressed-background-color);
}

.enhanced .track:has(~ .container-hover:active)::after,
.enhanced .track:has(~ input:active)::after {
  background-color: var(--indent-pressed-background-color);
  border-color: var(--indent-pressed-border-color);
}

.interactive-track-hover {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  right: calc(
    (1 - var(--_ratio, 0)) * (100% - var(--_thumb-size)) + var(--_thumb-size)
  );
  cursor: pointer;
}

.no-input .interactive-track-hover {
    cursor: default;
  }

.interactive-track {
  position: absolute;
  left: 18px;
  top: 0;
  bottom: 0;
  height: 4px;
  border-radius: 6px;
  right: calc(
    100% - var(--_ratio, 0) * (100% - var(--_thumb-size)) - var(--_thumb-half)
  );
  margin-top: auto;
  margin-bottom: auto;
  background: var(--selected-enabled-background-color);
  border-color: var(--selected-enabled-background-color);
  border-width: 1px;
  border-style: solid;
  pointer-events: none;
}

.enhanced .interactive-track {
  height: 32px;
  right: calc(100% - var(--_ratio, 0) * (100% - var(--_thumb-size)) - 30px);
}

.interactive-track-hover:hover ~ .interactive-track,
input:hover ~ .interactive-track {
  background: var(--selected-hover-background-color);
  border-color: var(--selected-hover-background-color);
}

.interactive-track-hover:active ~ .interactive-track,
input:active ~ .interactive-track {
  background: var(--selected-pressed-background-color);
  border-color: var(--selected-pressed-background-color);
}

/** slider thumb */

input::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  margin: 0;
  padding: 0;
  width: var(--_thumb-size);
  height: var(--_thumb-size);
  background: transparent;
  cursor: grab;
}

input::-moz-range-thumb {
  appearance: none;
  margin: 0;
  padding: 0;
  width: var(--_thumb-size);
  height: var(--_thumb-size);
  background: transparent;
  border: none;
  cursor: grab;
}

.no-input input::-webkit-slider-thumb {
  cursor: default;
}

.no-input input::-moz-range-thumb {
  cursor: default;
}

input:active::-webkit-slider-thumb {
  cursor: grabbing;
}

input:active::-moz-range-thumb {
  cursor: grabbing;
}

.no-input input:active::-webkit-slider-thumb {
  cursor: default;
}

.no-input input:active::-moz-range-thumb {
  cursor: default;
}

.thumb {
  position: absolute;
  top: 0;
  left: calc(var(--_ratio, 0) * (100% - var(--_thumb-size)));
  right: calc((1 - var(--_ratio, 0)) * (100% - var(--_thumb-size)));
  bottom: 0;
  border-radius: 6px;
  border-width: 2px;
  height: 28px;
  width: 12px;
  margin: auto;
  border-style: solid;
  border-color: var(--container-background-color);
  background: var(--selected-enabled-background-color);
  pointer-events: none;
}

:host:has(.no-input) {
  height: 24px;
  margin-left: -8px;
  margin-right: -8px;
}

.no-input .thumb {
    height: 12px;
    width: 12px;
  }

.enhanced .thumb {
  border-width: 4px;
  height: 32px;
  border-color: var(--selected-enabled-background-color);
  background: var(--container-background-color);
}

input:hover ~ .thumb {
  background: var(--selected-hover-background-color);
}

.enhanced input:hover ~ .thumb {
  border-color: var(--selected-hover-background-color);
  background: var(--container-background-color);
}

input:active ~ .thumb {
  background: var(--selected-pressed-background-color);
}

.enhanced input:active ~ .thumb {
  border-color: var(--selected-pressed-background-color);
  background: var(--container-background-color);
}
`;var y=Object.defineProperty,$=Object.getOwnPropertyDescriptor,s=(t,o,i,u)=>{for(var r=u>1?void 0:u?$(o,i):o,c=t.length-1,e;c>=0;c--)(e=t[c])&&(r=(u?e(o,i,r):e(r))||r);return u&&r&&y(o,i,r),r},_=(t=>(t.Normal="normal",t.Enhanced="enhanced",t.NoInput="no-input",t))(_||{}),a=class extends v{constructor(){super(...arguments),this.value=50,this.min=0,this.max=100,this.stepClick=10,this.variant="normal",this.hasLeftIcon=!1,this.hasRightIcon=!1,this.allowSeeking=!1,this.seekingSpeed=1/3,this.disabled=!1,this.animationFrame=null,this.isMouseDown=!1,this.isTouchActive=!1,this.targetValue=0,this.isDragging=!1,this.animationStartTime=null,this.animationStartValue=0,this.onWindowMouseMove=t=>{this.onMouseMove(t)},this.onWindowMouseUp=()=>{this.onMouseUp()},this.onWindowTouchMove=t=>{this.onTouchMove(t)},this.onWindowTouchEnd=()=>{this.onTouchEnd()}}get ratio(){let t=this.max-this.min;if(!Number.isFinite(t)||t<=0)return 0;let o=(this.value-this.min)/t;return Number.isFinite(o)?Math.max(0,Math.min(1,o)):0}onInput(t){this.value=t,this.dispatchEvent(new CustomEvent("value",{detail:this.value}))}onReduceClick(){this.disabled||this.onInput(Math.max(this.value-this.stepClick,this.min))}onIncreaseClick(){this.disabled||this.onInput(Math.min(this.value+this.stepClick,this.max))}get slider(){return this.renderRoot.querySelector('input[type="range"]')}isClickingThumb(t){let o=this.slider.getBoundingClientRect(),i=o.left+24,u=o.width-48,r=48,c=this.ratio,e=i+u*c,h;return"touches"in t?h=t.touches[0].clientX:h=t.clientX,Math.abs(h-e)<=r/2}onMouseDown(t){this.variant==="no-input"||this.disabled||this.isClickingThumb(t)||(this.isMouseDown=!0,this.updateTargetValue(t),t.preventDefault(),window.addEventListener("mousemove",this.onWindowMouseMove),window.addEventListener("mouseup",this.onWindowMouseUp),this.startAnimation())}onTouchStart(t){this.variant==="no-input"||this.disabled||this.isClickingThumb(t)||(this.isTouchActive=!0,this.updateTargetValue(t),t.preventDefault(),window.addEventListener("touchmove",this.onWindowTouchMove,{passive:!1}),window.addEventListener("touchend",this.onWindowTouchEnd),this.startAnimation())}onMouseMove(t){this.isMouseDown&&this.updateTargetValue(t)}onTouchMove(t){this.isTouchActive&&this.updateTargetValue(t)}onMouseUp(){this.isMouseDown=!1,window.removeEventListener("mousemove",this.onWindowMouseMove),window.removeEventListener("mouseup",this.onWindowMouseUp),this.stopAnimation()}onTouchEnd(){this.isTouchActive=!1,window.removeEventListener("touchmove",this.onWindowTouchMove),window.removeEventListener("touchend",this.onWindowTouchEnd),this.stopAnimation()}updateTargetValue(t){let o=this.slider.getBoundingClientRect(),i=o.left+24,u=o.width-48,c=((t instanceof MouseEvent?t.clientX:t.touches[0].clientX)-i)/u,e=parseFloat(this.slider.min),h=parseFloat(this.slider.max),d=e+(h-e)*c;this.step?this.targetValue=Math.round(d/this.step)*this.step:this.targetValue=d}startAnimation(){this.isDragging=this.allowSeeking,this.animationStartTime=performance.now(),this.animationStartValue=parseFloat(this.slider.value);let t=parseFloat(this.slider.min),o=parseFloat(this.slider.max),i=this.step,u=1/this.seekingSpeed*1e3,r=this.targetValue>this.animationStartValue?1:-1,c=()=>{let e=this.targetValue;if(!this.isDragging){let h=performance.now(),d=h-(this.animationStartTime??h),M=Math.abs(o-t),T=Math.min(d/u,1),l=this.animationStartValue+r*M*T;r>0?(e=i===void 0?l:Math.ceil((l-t)/i)*i+t,e=Math.min(this.targetValue,e)):(e=i===void 0?l:Math.floor((l-t)/i)*i+t,e=Math.max(this.targetValue,e))}parseFloat(this.slider.value)!==e&&(this.slider.value=String(e),this.slider.dispatchEvent(new Event("input"))),r>0&&e<this.targetValue||r<0&&e>this.targetValue?this.animationFrame=requestAnimationFrame(c):(this.isMouseDown||this.isTouchActive)&&(this.animationStartTime=performance.now(),this.animationStartValue=parseFloat(this.slider.value),this.animationFrame=requestAnimationFrame(c),this.isDragging=!0)};this.animationFrame=requestAnimationFrame(c)}stopAnimation(){this.animationFrame!==null&&(cancelAnimationFrame(this.animationFrame),this.animationFrame=null)}render(){return p`
      ${this.hasLeftIcon?p` <obc-icon-button
            ?disabled=${this.disabled}
            @click=${this.onReduceClick}
            variant="normal"
          >
            <slot name="icon-left"></slot>
          </obc-icon-button>`:null}
      <div
        class=${g({wrapper:!0,[this.variant]:!0,disabled:this.disabled})}
        style=${w({"--_ratio":String(this.ratio)})}
      >
        <div class="track"></div>
        <input
          type="range"
          min=${this.min}
          max=${this.max}
          step=${f(this.step)}
          .value=${this.value.toString()}
          ?disabled=${this.variant==="no-input"||this.disabled}
          class="slider"
          @input=${t=>{this.value=Number(t.target.value),this.dispatchEvent(new CustomEvent("value",{detail:this.value}))}}
          @mousedown=${this.onMouseDown}
          @touchstart=${this.onTouchStart}
          @mousemove=${this.onMouseMove}
          @touchmove=${this.onTouchMove}
          @mouseup=${this.onMouseUp}
          @touchend=${this.onTouchEnd}
        />
        <div
          class="interactive-track-hover"
          @mousedown=${this.onMouseDown}
          @touchstart=${this.onTouchStart}
          @mousemove=${this.onMouseMove}
          @touchmove=${this.onTouchMove}
          @mouseup=${this.onMouseUp}
          @touchend=${this.onTouchEnd}
        ></div>
        <div
          class="container-hover"
          @mousedown=${this.onMouseDown}
          @touchstart=${this.onTouchStart}
          @mousemove=${this.onMouseMove}
          @touchmove=${this.onTouchMove}
          @mouseup=${this.onMouseUp}
          @touchend=${this.onTouchEnd}
        ></div>
        <div class="interactive-track"></div>
        <div class="thumb"></div>
      </div>
      ${this.hasRightIcon?p`<obc-icon-button
            ?disabled=${this.disabled}
            @click=${this.onIncreaseClick}
            variant="normal"
          >
            <slot name="icon-right"></slot>
          </obc-icon-button>`:null}
    `}};a.styles=b(x);s([n({type:Number})],a.prototype,"value",2);s([n({type:Number})],a.prototype,"min",2);s([n({type:Number})],a.prototype,"max",2);s([n({type:Number})],a.prototype,"step",2);s([n({type:Number})],a.prototype,"stepClick",2);s([n({type:String})],a.prototype,"variant",2);s([n({type:Boolean})],a.prototype,"hasLeftIcon",2);s([n({type:Boolean})],a.prototype,"hasRightIcon",2);s([n({type:Boolean})],a.prototype,"allowSeeking",2);s([n({type:Number})],a.prototype,"seekingSpeed",2);s([n({type:Boolean})],a.prototype,"disabled",2);a=s([k("obc-slider")],a);export{_ as a,a as b};
