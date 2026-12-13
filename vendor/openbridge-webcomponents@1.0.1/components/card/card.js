import"../../chunks/IBSGWOPM.js";import"../../chunks/FLUDTAHP.js";import"../../chunks/VUN5DKUD.js";import{a as g,b as n}from"../../chunks/KA365Y2V.js";import{a as w}from"../../chunks/BBHVA4E2.js";import{a as p,b as v,g as u,i as b,j as d,k as h,l as m,q as f}from"../../chunks/DBQBQTHX.js";var y=v`
          * {
            -webkit-tap-highlight-color: transparent;
          }

:host {
  display: block;
  width: 100%;
}

* {
  box-sizing: border-box;
  user-select: none;
}

.wrapper {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  border: 1px solid var(--border-outline-color);
  background: var(--container-background-color);
  height: 100%;
  width: 100%;
  border-radius: var(--ui-components-card-border-radius-regular);
  overflow: hidden;
  anchor-name: --card;
}

.wrapper.has-dialog {
  appearance: none;
  padding: 0;
  margin: 0;
  /* prettier-ignore */
}

.wrapper.has-dialog {
            cursor: pointer;
}

.wrapper.has-dialog:focus {
            outline: none;
}

.wrapper.has-dialog ::after {
            border-color: var(--flat-enabled-border-color);
            background-color: var(--flat-enabled-background-color);
            border-width: 1px;
            border-style: solid;
            cursor: pointer;
            --base-border-color: var(--flat-enabled-border-color);
            --base-background-color: var(--flat-enabled-background-color);
}

.wrapper.has-dialog.activated ::after {
            border-color: var(--flat-activated-border-color);
            background-color: var(--flat-activated-background-color);
            --base-border-color: var(--flat-activated-border-color);
            --base-background-color: var(--flat-activated-background-color);
}

@media (hover:hover) {

.wrapper.has-dialog:hover ::after {
                        border-color: color-mix(in srgb, var(--flat-hover-border-color) calc(var(--obc-can-hover) * 100%), var(--base-border-color));
                        background-color: color-mix(in srgb, var(--flat-hover-background-color) calc(var(--obc-can-hover) * 100%), var(--base-background-color));
            }
}

.wrapper.has-dialog:active ::after {
            border-color: var(--flat-pressed-border-color);
            background-color: var(--flat-pressed-background-color);
}

.wrapper.has-dialog:focus-visible ::after {
            outline-color: var(--border-focus-color);
            outline-width: var(--global-size-spacing-border-weight-focusframe);
            outline-style: solid;
            border-color: var(--container-global-color);
            z-index: 1;
}

.wrapper.has-dialog:disabled ::after {
            border-color: var(--flat-disabled-border-color);
            background-color: var(--flat-disabled-background-color);
            cursor: not-allowed;
            color: var(--on-flat-disabled-color) !important;
}

.wrapper.has-dialog.disabled ::after {
            border-color: var(--flat-disabled-border-color);
            background-color: var(--flat-disabled-background-color);
            cursor: not-allowed;
            color: var(--on-flat-disabled-color) !important;
}

.wrapper.has-dialog:disabled {
            cursor: not-allowed;
}

.wrapper.has-dialog.disabled {
            cursor: not-allowed;
}

.wrapper.has-dialog {
  box-shadow: var(--shadow-flat);
}

.wrapper.has-dialog::after {
  content: "";
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
}

.wrapper.has-dialog:hover::after {
    border-color: var(--flat-hover-border-color);
    background-color: var(--flat-hover-background-color);
  }

.wrapper.has-dialog:active::after {
    border-color: var(--flat-pressed-border-color);
    background-color: var(--flat-pressed-background-color);
  }

.wrapper.has-dialog:focus-visible::after {
    outline-color: var(--border-focus-color);
    outline-width: var(--global-size-spacing-border-weight-focusframe);
    outline-style: solid;
    border-color: var(--container-global-color);
    z-index: 1;
  }

.header {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  justify-content: space-between;
  width: 100%;
}

.header .actions {
    display: flex;
    flex-direction: row;
    justify-content: flex-end;
    align-items: center;
  }

.header .title {
    align-self: unset;
  }

.icon {
  width: 24px;
  height: 24px;
  color: var(--element-neutral-color);
}

.title {
  flex-shrink: 0;
  height: var(--ui-components-card-heading-container-height);
  padding: 0 4px;
  gap: 8px;
  font-family: var(--font-family-main);
  font-size: 12px;
  font-style: normal;
  font-weight: var(--global-typography-ui-overline-font-weight);
  line-height: 16px;
  letter-spacing: 1px;
  font-feature-settings:
    "liga" off,
    "clig" off,
    "ss04" on;
  color: var(--element-neutral-color);
  display: flex;
  align-items: center;
  justify-content: center;
}

.content {
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  width: 100%;
  height: 100%;
}

.dialog-wrapper {
  position: absolute;
  position-anchor: --card;
  left: anchor(left);
  top: anchor(top);
  max-width: 100vw;
  max-height: 100vh;
  position-area: right;
  z-index: 2;
  border-radius: 8px;
  background: var(--container-global-color, #fcfcfc);
  /* Shadow/Floating */
  box-shadow: var(--shadow-floating);
  border-radius: 0;
  overflow: hidden;
  flex-shrink: 0;
  border-radius: 12px;
  padding: 0;
  margin: 0;
  border: 1px solid var(--border-outline-color);
  background: var(--container-background-color);
  box-shadow: var(--shadow-overlay-x) var(--shadow-overlay-y)
    var(--shadow-overlay-blur) var(--shadow-overlay-spread)
    var(--shadow-overlay-color);
}

.dialog-wrapper .header {
    border-bottom: 1px solid var(--border-outline-color);
  }

.dialog-wrapper::backdrop {
  background-color: transparent;
}
`;var T=Object.defineProperty,x=Object.getOwnPropertyDescriptor,a=(o,t,i,l)=>{for(var e=l>1?void 0:l?x(t,i):t,s=o.length-1,c;s>=0;s--)(c=o[s])&&(e=(l?c(t,i,e):c(e))||e);return l&&e&&T(t,i,e),e},r=class extends b{constructor(){super(...arguments),this.showTitle=!0,this.hasDialog=!1,this.dialogTimeOutSeconds=2e4,this.dialogVisibleTimerSeconds=1e4,this.countdownSeconds=0,this.showCountdown=!1}render(){let o=this.hasDialog?g`button`:g`section`;return n`
      <${o} class=${w({wrapper:!0,"has-dialog":this.hasDialog})} @click=${this.openDialog}>
        ${this.showTitle?n`<div class="header">
                <div></div>
                <div class="title">
                  <slot name="title"></slot>
                </div>
                ${this.hasDialog?n`
                      <obi-chevron-right-google
                        class="icon"
                      ></obi-chevron-right-google>
                    `:n`<div></div>`}
              </div>`:u}
        <div class="content">
          <slot></slot>
        </div>
      </${o}>
      ${this.hasDialog?n`
              <dialog class="dialog-wrapper" closedby="any" popover>
                <div class="header">
                  <div></div>
                  <div class="title">
                    <slot name="dialog-title"></slot>
                  </div>
                  <div class="actions">
                    <obc-icon-button
                      @click=${this.closeDialog}
                      variant="flat"
                      .progress=${this.showCountdown?this.getProgressPercentage():void 0}
                    >
                      <obi-close-google></obi-close-google>
                    </obc-icon-button>
                  </div>
                </div>

                <div class="content">
                  <slot name="dialog-content"></slot>
                </div>
              </dialog>
            `:""}
    `}closeDialog(o){o.stopPropagation(),this.clearAllTimers(),this.removeUserActivityListeners(),this.dialog.close()}openDialog(){this.dialog&&(this.dialog.showModal(),this.startDialogTimer(),this.addUserActivityListeners())}startDialogTimer(){this.clearAllTimers();let o=this.dialogTimeOutSeconds-this.dialogVisibleTimerSeconds;this.countdownStartTimer=window.setTimeout(()=>{this.startCountdown()},o),this.dialogTimer=window.setTimeout(()=>{this.dialog.close(),this.clearAllTimers()},this.dialogTimeOutSeconds)}startCountdown(){this.showCountdown=!0;let o=performance.now(),t=this.dialogVisibleTimerSeconds,i=l=>{let e=l-o,s=Math.max(0,t-e);if(this.countdownSeconds=s/1e3,s<=0){this.clearAllTimers();return}this.countdownTimer=requestAnimationFrame(i)};this.countdownTimer=requestAnimationFrame(i)}clearAllTimers(){this.dialogTimer&&(clearTimeout(this.dialogTimer),this.dialogTimer=void 0),this.countdownTimer&&(cancelAnimationFrame(this.countdownTimer),this.countdownTimer=void 0),this.countdownStartTimer&&(clearTimeout(this.countdownStartTimer),this.countdownStartTimer=void 0),this.showCountdown=!1,this.countdownSeconds=0}getProgressPercentage(){let o=this.dialogVisibleTimerSeconds/1e3,t=this.countdownSeconds/o*100;return Math.max(0,t)}addUserActivityListeners(){this.userActivityHandler=()=>{this.resetDialogTimer()},window.addEventListener("mousemove",this.userActivityHandler),window.addEventListener("touchstart",this.userActivityHandler),window.addEventListener("touchmove",this.userActivityHandler),window.addEventListener("keydown",this.userActivityHandler)}removeUserActivityListeners(){this.userActivityHandler&&(window.removeEventListener("mousemove",this.userActivityHandler),window.removeEventListener("touchstart",this.userActivityHandler),window.removeEventListener("touchmove",this.userActivityHandler),window.removeEventListener("keydown",this.userActivityHandler),this.userActivityHandler=void 0)}resetDialogTimer(){this.clearAllTimers(),this.startDialogTimer()}disconnectedCallback(){super.disconnectedCallback(),this.clearAllTimers(),this.removeUserActivityListeners()}};r.styles=p(y);a([d({type:Boolean,attribute:!1})],r.prototype,"showTitle",2);a([d({type:Boolean})],r.prototype,"hasDialog",2);a([d({type:Number})],r.prototype,"dialogTimeOutSeconds",2);a([d({type:Number})],r.prototype,"dialogVisibleTimerSeconds",2);a([m("dialog")],r.prototype,"dialog",2);a([h()],r.prototype,"countdownSeconds",2);a([h()],r.prototype,"showCountdown",2);r=a([f("obc-card")],r);export{r as ObcCard};
