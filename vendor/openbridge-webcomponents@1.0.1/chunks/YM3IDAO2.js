import{a as h,b as u}from"./F6HM72IY.js";import{a as f}from"./BBHVA4E2.js";import{a as p,b as c,c as b,i as g,j as l,m as v,q as m}from"./DBQBQTHX.js";var y=c`
          * {
            -webkit-tap-highlight-color: transparent;
          }

:host {
  isolation: isolate;
}

.outer-wrapper {
  box-sizing: border-box;
  width: 100%;
  display: flex;
  align-items: center;
  min-height: var(--ui-components-toggle-button-touch-target-size);
}

.outer-wrapper.hug-text {
    width: fit-content;
  }

.outer-wrapper.icon-text-under .wrapper {
    height: var(--ui-components-toggle-button-toggle-button-item-visual-size);
    align-items: flex-start;
  }

.outer-wrapper.disabled .wrapper {
    background-color: var(--indent-disabled-background-color);
    border-color: var(--indent-disabled-border-color);
  }

.outer-wrapper.large:not(.icon-text-under) .wrapper {
    height: 100%;
  }

.wrapper {
  box-sizing: border-box;
  display: flex;
  position: relative;
  align-items: center;
  height: var(--ui-components-toggle-button-toggle-button-item-visual-size);
  outline: 1px solid var(--indent-enabled-border-color);
  outline-offset: -1px;
  width: 100%;
  background: var(--indent-enabled-background-color);
  flex-shrink: 0;
  border-radius: var(--ui-components-toggle-button-border-radius);
}

.outer-wrapper.flat .wrapper {
  background: none;
  outline: none;
  border: none;
}

.outer-wrapper ::slotted(*:not(:first-child):not([selected]))::before {
    box-sizing: border-box;
    content: "";
    position: absolute;
    top: 0;
    bottom: 0;
    margin-left: -0.5px;
    margin-top: auto;
    margin-bottom: auto;
    z-index: -1;
    display: block;
    width: 1px;
    border-radius: 1px;
    background: var(--border-divider-color);
    height: var(--ui-components-divider-height-small);
    fill: var(--border-divider-color);
  }

.outer-wrapper.icon-text-under {
  padding: 0;
  align-items: flex-start;
}

::slotted(:not([showdivider]))::before {
  content: none !important;
}

.wrapper ::slotted(*) {
  flex: 1;
}
`;var x=Object.defineProperty,O=Object.getOwnPropertyDescriptor,o=(t,e,a,i)=>{for(var r=i>1?void 0:i?O(e,a):e,n=t.length-1,d;n>=0;n--)(d=t[n])&&(r=(i?d(e,a,r):d(r))||r);return i&&r&&x(e,a,r),r},s=class extends g{constructor(){super(...arguments),this.value="",this.type=h.text,this.variant=u.regular,this.hugText=!1,this.externalControl=!1,this.disabled=!1,this.large=!1,this._originalDisabledStates=new Map}hasAnyEnabledOption(){return this.disabled?!1:Array.from(this.options).some(t=>!t.disabled)}canSelectOption(t){if(this.disabled)return!1;let e=this.getOptionByValue(t);return e!==null&&!e.disabled}getOptionByValue(t){return Array.from(this.options).find(e=>e.value===t)||null}getFirstSelectableOption(){return this.disabled?null:Array.from(this.options).find(t=>!t.disabled)||null}updateSelection(t,e=!0){let a=this.value;if(!this.hasAnyEnabledOption()){this.options.forEach(i=>{i.selected=i.value===this.value}),this.setNoDivider();return}if(!this.canSelectOption(t)){if(this.value&&this.getOptionByValue(this.value)){this.options.forEach(r=>{r.selected=r.value===this.value}),this.setNoDivider();return}t=this.getFirstSelectableOption()?.value||""}this.value=t,this.options.forEach(i=>{i.selected=i.value===t}),this.setNoDivider(),e&&a!==t&&this.dispatchEvent(new CustomEvent("value",{detail:{value:t,previousValue:a}}))}updateActivated(t){t?this.options.forEach(e=>{e.activated=e.value===t}):this.options.forEach(e=>{e.activated=!1})}setNoDivider(){let t=Array.from(this.options).findIndex(a=>a.selected);if(this.options.forEach(a=>{a.showDivider=!0}),t===-1)return;let e=this.options[t+1];e&&(e.showDivider=!1)}firstUpdated(t){super.firstUpdated(t);let e=Array.from(this.options).map(i=>i.value),a=new Set(e);if(e.length!==a.size&&console.warn("Toggle button group has duplicate values. This may cause unexpected behavior."),this.options.forEach(i=>{this._originalDisabledStates.set(i,i.hasAttribute("disabled")),i.addEventListener("selected",n=>this.handleOptionClick(n)),new MutationObserver(n=>{n.forEach(d=>{d.attributeName==="disabled"&&!i.hasAttribute("data-group-disabled")&&(this._originalDisabledStates.set(i,i.hasAttribute("disabled")),this.handleOptionDisabledChange())})}).observe(i,{attributes:!0,attributeFilter:["disabled"]}),i.type=this.type,i.variant=this.variant,i.hugText=this.hugText,i.large=this.large,this.disabled&&(i.setAttribute("data-group-disabled","true"),i.disabled=!0)}),!this.value||!this.getOptionByValue(this.value)){let i=this.getFirstSelectableOption();i&&this.updateSelection(i.value,!1)}else this.updateSelection(this.value,!1);this.activated&&this.updateActivated(this.activated)}handleOptionDisabledChange(){if(this.getOptionByValue(this.value)?.disabled&&this.hasAnyEnabledOption()){let e=this.getFirstSelectableOption();e&&this.updateSelection(e.value)}}handleOptionClick(t){let{value:e}=t.detail;this.externalControl?this.dispatchEvent(new CustomEvent("value",{detail:{value:e,previousValue:this.value}})):this.updateSelection(e)}willUpdate(t){t.has("value")&&this.updateSelection(this.value),t.has("activated")&&this.updateActivated(this.activated),(t.has("type")||t.has("variant")||t.has("hugText")||t.has("large"))&&this.options.forEach(e=>{e.type=this.type,e.variant=this.variant,e.hugText=this.hugText,e.large=this.large}),t.has("disabled")&&this.options.forEach(e=>{if(this.disabled)e.setAttribute("data-group-disabled","true"),e.disabled=!0;else{e.removeAttribute("data-group-disabled");let a=this._originalDisabledStates.get(e)||!1;e.disabled=a}})}updated(t){if(super.updated(t),this.getOptionByValue(this.value)?.disabled&&this.hasAnyEnabledOption()){let a=this.getFirstSelectableOption();a&&this.updateSelection(a.value)}}render(){let t={"outer-wrapper":!0,flat:this.variant===u.flat,regular:this.variant===u.regular,"hug-text":this.hugText,"icon-text-under":this.type===h.iconTextUnder,disabled:this.disabled,large:this.large};return b`
      <div class=${f(t)}>
        <div class="wrapper">
          <slot></slot>
        </div>
      </div>
    `}};s.styles=p(y);o([l({type:String})],s.prototype,"value",2);o([l({type:String})],s.prototype,"activated",2);o([l({type:String})],s.prototype,"type",2);o([l({type:String})],s.prototype,"variant",2);o([l({type:Boolean})],s.prototype,"hugText",2);o([l({type:Boolean})],s.prototype,"externalControl",2);o([l({type:Boolean,reflect:!0})],s.prototype,"disabled",2);o([l({type:Boolean,reflect:!0})],s.prototype,"large",2);o([v({selector:"obc-toggle-button-option"})],s.prototype,"options",2);s=o([m("obc-toggle-button-group")],s);export{s as a};
