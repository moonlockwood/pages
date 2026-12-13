import"../../chunks/H7FJFS3W.js";import"../../chunks/SUFOZ6DQ.js";import"../../chunks/OWQMBOYC.js";import"../../chunks/KA365Y2V.js";import"../../chunks/OOOD4O5C.js";import{a as m}from"../../chunks/BBHVA4E2.js";import{a as y,b as f,c as n,d as v,g as s,i as u,j as t,q as c}from"../../chunks/DBQBQTHX.js";var b=f`
          * {
            -webkit-tap-highlight-color: transparent;
          }

* {
  box-sizing: border-box;
}

:host {
  display: block;
  width: fit-content;
}

.wrapper {
  display: flex;
  flex-direction: column;
  width: fit-content;
  padding: var(--instrument-components-readout-padding-vertical)
    var(--instrument-components-readout-padding-horizontal);
}

.wrapper.horizontal {
    flex-direction: row;
    align-items: center;
  }

.wrapper .setpoint,.wrapper .value,.wrapper .label,.wrapper .src {
    display: flex;
    flex-direction: row;
    justify-content: space-between;
    align-items: center;
    padding: 0px var(--instrument-components-readout-padding-horizontal);
  }

.wrapper .setpoint {
    color: var(--instrument-enhanced-secondary-color);
    font-family: var(--global-typography-font-family);
    font-weight: var(
    --global-typography-instrument-value-regular-font-weight-regular
  );
    font-size: var(--global-typography-instrument-value-regular-font-size);
    line-height: var(--global-typography-instrument-value-regular-line-height);
    font-feature-settings:
    "liga" off,
    "clig" off,
    "ss04" on;
    transition: opacity 10ms ease-in-out;
  }

.wrapper.hide-setpoint .setpoint {
      opacity: 0;
      transition: opacity 0.2s ease-in-out;
    }

.wrapper.horizontal.enhanced .setpoint {
    font-family: var(--global-typography-font-family);
    font-weight: var(
    --global-typography-instrument-value-large-font-weight-regular
  );
    font-size: var(--global-typography-instrument-value-large-font-size);
    line-height: var(--global-typography-instrument-value-large-line-height);
    letter-spacing: var(
    --global-typography-instrument-value-large-letter-spacing
  );
    font-feature-settings:
    "liga" off,
    "clig" off,
    "ss04" on;
  }

.wrapper .value {
    font-family: var(--global-typography-font-family);
    font-weight: var(
    --global-typography-instrument-value-regular-font-weight-active
  );
    font-size: var(--global-typography-instrument-value-regular-font-size);
    line-height: var(--global-typography-instrument-value-regular-line-height);
    font-feature-settings:
    "liga" off,
    "clig" off,
    "ss04" on;
    padding: 0px var(--instrument-components-readout-padding-horizontal);
    justify-content: end;
  }

:is(.wrapper .value) .value-hint-zero {
      opacity: 0;
      color: var(--border-outline-color);
    }

:is(.wrapper .value) .value-blue {
      color: var(--instrument-enhanced-secondary-color);
    }

.wrapper.show-zero-padding .value-hint-zero {
      opacity: 1;
    }

.wrapper .label {
    justify-content: end;
    gap: var(--instrument-components-readout-icon-spacing);
    color: var(--element-neutral-color);
    text-wrap: nowrap;
  }

:is(.wrapper .label) .tag {
      font-family: var(--global-typography-font-family);
      font-weight: var(--global-typography-instrument-label-font-weight);
      font-size: var(--global-typography-instrument-label-font-size);
      line-height: var(--global-typography-instrument-label-line-height);
      font-feature-settings:
    "liga" off,
    "clig" off,
    "ss04" on;
      width: var(--obc-instrument-field-tag-width);
    }

:is(.wrapper .label) .unit {
      font-family: var(--global-typography-font-family);
      font-weight: var(--global-typography-instrument-unit-font-weight);
      font-size: var(--global-typography-instrument-unit-font-size);
      line-height: var(--global-typography-instrument-unit-line-height);
      font-feature-settings:
    "liga" off,
    "clig" off,
    "ss04" on;
    }

.wrapper.off .label {
    color: var(--element-inactive-color);
  }

.wrapper.horizontal.enhanced {
    height: 48px;
  }

.wrapper.horizontal.enhanced .label {
      flex-direction: column;
      align-items: start;
      justify-content: center;
      gap: 0;
    }

.wrapper.horizontal .label {
      align-items: start;
    }

.wrapper .src {
    font-family: var(--global-typography-font-family);
    font-weight: var(--global-typography-instrument-unit-font-weight);
    font-size: var(--global-typography-instrument-unit-font-size);
    line-height: var(--global-typography-instrument-unit-line-height);
    font-feature-settings:
    "liga" off,
    "clig" off,
    "ss04" on;
    color: var(--element-neutral-color);
    justify-content: end;
    width: var(--obc-instrument-field-source-width);
    box-sizing: content-box;
  }

.wrapper.off .src {
    color: var(--element-inactive-color);
  }

.wrapper.horizontal .src {
    justify-content: start;
  }

.wrapper.horizontal.enhanced .src {
    font-family: var(--font-family-main);
    font-weight: var(--global-typography-ui-body-font-weight);
    font-size: var(--global-typography-ui-body-font-size);
    line-height: var(--global-typography-ui-body-line-height);
    font-feature-settings:
    "liga" off,
    "clig" off,
    "ss04" on;
  }

.wrapper.neutral-color .value-blue {
      color: var(--element-neutral-color);
    }

.wrapper.off .value-blue {
      color: var(--element-inactive-color);
    }

.wrapper.enhanced .value {
      font-family: var(--global-typography-font-family);
      font-weight: var(
    --global-typography-instrument-value-large-font-weight-active
  );
      font-size: var(--global-typography-instrument-value-large-font-size);
      line-height: var(--global-typography-instrument-value-large-line-height);
      letter-spacing: var(
    --global-typography-instrument-value-large-letter-spacing
  );
      font-feature-settings:
    "liga" off,
    "clig" off,
    "ss04" on;
    }

.wrapper .divider {
    height: var(--instrument-components-readout-divider-height-regular);
    width: 1px;
    background-color: var(--border-outline-color);
    border-radius: 1px;
    margin: 0
      calc(var(--instrument-components-readout-padding-horizontal) - 0.5px);
  }

.wrapper.regular .divider {
    height: var(--instrument-components-readout-divider-height-small);
  }

.wrapper:has(.src-picker) .src-divider {
    margin-right: 0;
  }

.wrapper .src:has(.src-picker) {
    padding-left: 0;
  }

.wrapper .src-picker {
    anchor-name: --src-picker;
  }

.wrapper .src-picker::part(visible-wrapper) {
    padding: 0;
    padding-left: calc(
      var(--instrument-components-readout-padding-horizontal) - 0.5px +
        var(--instrument-components-readout-icon-spacing)
    );
    border: 0;
  }

.wrapper .src-picker::part(label) {
    padding: 0;
    font-family: var(--font-family-main);
    font-weight: var(--global-typography-ui-body-font-weight);
    font-size: var(--global-typography-ui-body-font-size);
    line-height: var(--global-typography-ui-body-line-height);
    font-feature-settings:
    "liga" off,
    "clig" off,
    "ss04" on;
    color: var(--element-neutral-color);
  }

.wrapper.center .label {
  justify-content: center;
}

.src-picker-content {
  position: absolute;
  position-anchor: --src-picker;
  top: calc(anchor(bottom) - 8px);
  left: anchor(left);
}
`;var z=Object.defineProperty,x=Object.getOwnPropertyDescriptor,w=(i,a,p,l)=>{for(var o=l>1?void 0:l?x(a,p):a,h=i.length-1,g;h>=0;h--)(g=i[h])&&(o=(l?g(a,p,o):g(o))||o);return l&&o&&z(a,p,o),o},d=class extends u{constructor(){super(...arguments),this.useCssColor=!1,this.icon=v`<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
<path d="M8.9313 10C8.32548 10 8.02257 10 7.88231 10.1198C7.76061 10.2237 7.69602 10.3797 7.70858 10.5392C7.72305 10.7231 7.93724 10.9373 8.36561 11.3657L11.4342 14.4343C11.6323 14.6323 11.7313 14.7313 11.8454 14.7684C11.9458 14.8011 12.054 14.8011 12.1544 14.7684C12.2686 14.7313 12.3676 14.6323 12.5656 14.4343L15.6342 11.3657C16.0626 10.9373 16.2768 10.7231 16.2913 10.5392C16.3038 10.3797 16.2392 10.2237 16.1175 10.1198C15.9773 10 15.6744 10 15.0686 10H8.9313Z" fill="currentColor"/>
</svg>
`,this.iconCss=v`<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
<path d="M8.9313 10C8.32548 10 8.02257 10 7.88231 10.1198C7.76061 10.2237 7.69602 10.3797 7.70858 10.5392C7.72305 10.7231 7.93724 10.9373 8.36561 11.3657L11.4342 14.4343C11.6323 14.6323 11.7313 14.7313 11.8454 14.7684C11.9458 14.8011 12.054 14.8011 12.1544 14.7684C12.2686 14.7313 12.3676 14.6323 12.5656 14.4343L15.6342 11.3657C16.0626 10.9373 16.2768 10.7231 16.2913 10.5392C16.3038 10.3797 16.2392 10.2237 16.1175 10.1198C15.9773 10 15.6744 10 15.0686 10H8.9313Z" style="fill: var(--element-active-color)"/>
</svg>
`}render(){return n`
      <div class="wrapper">${this.useCssColor?this.iconCss:this.icon}</div>
    `}};d.styles=f`
    .wrapper {
      height: 100%;
      width: 100%;
      line-height: 0;
    }
    .wrapper > * {
      height: 100%;
      width: 100%;
    }
  `;w([t({type:Boolean})],d.prototype,"useCssColor",2);d=w([c("obi-drop-down-google")],d);var C=Object.defineProperty,S=Object.getOwnPropertyDescriptor,r=(i,a,p,l)=>{for(var o=l>1?void 0:l?S(a,p):a,h=i.length-1,g;h>=0;h--)(g=i[h])&&(o=(l?g(a,p,o):g(o))||o);return l&&o&&C(a,p,o),o},D=(i=>(i.regular="regular",i.enhanced="enhanced",i))(D||{}),e=class extends u{constructor(){super(...arguments),this.size="regular",this.hasSetpoint=!1,this.hasSrc=!1,this.maxDigits=1,this.showZeroPadding=!1,this.fractionDigits=0,this.tag="",this.unit="",this.src="",this.neutralColor=!1,this.horizontal=!1,this.center=!1,this.labelOnly=!1,this.off=!1,this.autoHideSetpoint=!1,this.autoHideDeadband=0}dashedGenerator(){let i=this.showZeroPadding?Math.max(this.maxDigits,1):1;if(this.fractionDigits<1)return"-".repeat(i);{let a=i-this.fractionDigits;return"-".repeat(Math.max(a,1))+"."+"-".repeat(this.fractionDigits)}}render(){let i=this.hasSetpoint&&this.autoHideSetpoint&&this.setpoint!==void 0&&this.value!==void 0&&Math.abs(this.setpoint-this.value)<=this.autoHideDeadband;return n`
      <div
        class=${m({wrapper:!0,[this.size]:!0,"neutral-color":this.neutralColor,off:this.off,horizontal:this.horizontal,center:this.center,"left-aligned":this.labelOnly||this.horizontal&&!this.hasSetpoint,"hide-setpoint":i,"show-zero-padding":this.showZeroPadding})}
      >
        ${this.horizontal&&this.size==="regular"?n`<div class="label">
              <div class="tag" part="tag">${this.tag}</div>
            </div>`:s}
        ${this.hasSetpoint?n`<div class="setpoint">
              <svg
                class="setpoint-arrow"
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  fill="var(--instrument-enhanced-secondary-color)"
                  d="M4.66797 4.80263C4.66797 4.14363 5.45194 3.76746 6.0013 4.16286L10.4456 7.17243C11.0312 7.56899 11.0314 8.43154 10.4459 8.82828L6.0013 11.8401C5.45194 12.2355 4.66797 11.8593 4.66797 11.2003L4.66797 4.80263Z"
                  fill="var(--instrument-enhanced-primary-color)"
                />
              </svg>
              <div class="setpoint-value">${this.setpointValueBlueNumbers}</div>
            </div>`:s}
        ${this.horizontal&&!this.labelOnly&&this.hasSetpoint?n`<div class="divider"></div>`:s}
        ${this.labelOnly?s:n` <div class="value">
              ${this.off?n`<div class="value-blue">
                    <slot name="off-value">OFF</slot>
                  </div>`:n` <div class="value-hint-zero">${this.hintZeros}</div>
                    <div class="value-blue">${this.valueBlueNumbers}</div>`}
            </div>`}
        <div class="label" part="label">
          ${this.horizontal&&this.size==="regular"?s:n`<div class="tag" part="tag">${this.tag}</div>`}
          <div class="unit">${this.unit}</div>
        </div>
        ${this.hasSrc&&this.horizontal?n`<div class="divider src-divider"></div>`:s}
        ${this.hasSrc?n`<div class="src">${this.src}</div>`:s}
      </div>
    `}get setpointValueBlueNumbers(){return this.setpoint===void 0?this.dashedGenerator():this.setpoint.toFixed(this.fractionDigits)}get valueBlueNumbers(){return this.value===void 0?this.dashedGenerator():this.value.toFixed(this.fractionDigits)}get hintZeros(){if(this.value===void 0||this.value<0)return"";let i=this.valueBlueNumbers.length,a=this.maxDigits-i;return a>0?"0".repeat(a):""}};e.styles=y(b);r([t({type:String})],e.prototype,"size",2);r([t({type:Number})],e.prototype,"setpoint",2);r([t({type:Boolean})],e.prototype,"hasSetpoint",2);r([t({type:Boolean})],e.prototype,"hasSrc",2);r([t({type:Number})],e.prototype,"value",2);r([t({type:Number})],e.prototype,"maxDigits",2);r([t({type:Boolean})],e.prototype,"showZeroPadding",2);r([t({type:Number})],e.prototype,"fractionDigits",2);r([t({type:String})],e.prototype,"tag",2);r([t({type:String})],e.prototype,"unit",2);r([t({type:String})],e.prototype,"src",2);r([t({type:Boolean})],e.prototype,"neutralColor",2);r([t({type:Boolean})],e.prototype,"horizontal",2);r([t({type:Boolean})],e.prototype,"center",2);r([t({type:Boolean})],e.prototype,"labelOnly",2);r([t({type:Boolean})],e.prototype,"off",2);r([t({type:Boolean})],e.prototype,"autoHideSetpoint",2);r([t({type:Number})],e.prototype,"autoHideDeadband",2);e=r([c("obc-instrument-field")],e);export{D as InstrumentFieldSize,e as ObcInstrumentField};
