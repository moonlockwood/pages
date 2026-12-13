import{b as L,c as n,d as h,i as v,j as w,q as g}from"./DBQBQTHX.js";var m=Object.defineProperty,a=Object.getOwnPropertyDescriptor,c=(p,s,o,t)=>{for(var e=t>1?void 0:t?a(s,o):s,i=p.length-1,l;i>=0;i--)(l=p[i])&&(e=(t?l(s,o,e):l(e))||e);return t&&e&&m(s,o,e),e},r=class extends v{constructor(){super(...arguments),this.useCssColor=!1,this.icon=h`<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
<path d="M19 6.41L17.59 5L12 10.59L6.41 5L5 6.41L10.59 12L5 17.59L6.41 19L12 13.41L17.59 19L19 17.59L13.41 12L19 6.41Z" fill="currentColor"/>
</svg>
`,this.iconCss=h`<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
<path d="M19 6.41L17.59 5L12 10.59L6.41 5L5 6.41L10.59 12L5 17.59L6.41 19L12 13.41L17.59 19L19 17.59L13.41 12L19 6.41Z" style="fill: var(--element-active-color)"/>
</svg>
`}render(){return n`
      <div class="wrapper">${this.useCssColor?this.iconCss:this.icon}</div>
    `}};r.styles=L`
    .wrapper {
      height: 100%;
      width: 100%;
      line-height: 0;
    }
    .wrapper > * {
      height: 100%;
      width: 100%;
    }
  `;c([w({type:Boolean})],r.prototype,"useCssColor",2);r=c([g("obi-close-google")],r);
