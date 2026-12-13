import{b as n,c as v,d as h,i as g,j as w,q as c}from"./DBQBQTHX.js";var a=Object.defineProperty,f=Object.getOwnPropertyDescriptor,m=(p,t,o,r)=>{for(var e=r>1?void 0:r?f(t,o):t,i=p.length-1,l;i>=0;i--)(l=p[i])&&(e=(r?l(t,o,e):l(e))||e);return r&&e&&a(t,o,e),e},s=class extends g{constructor(){super(...arguments),this.useCssColor=!1,this.icon=h`<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
<path d="M8.59009 7.41L10.0001 6L16.0001 12L10.0001 18L8.59009 16.59L13.1701 12L8.59009 7.41Z" fill="currentColor"/>
</svg>
`,this.iconCss=h`<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
<path d="M8.59009 7.41L10.0001 6L16.0001 12L10.0001 18L8.59009 16.59L13.1701 12L8.59009 7.41Z" style="fill: var(--element-active-color)"/>
</svg>
`}render(){return v`
      <div class="wrapper">${this.useCssColor?this.iconCss:this.icon}</div>
    `}};s.styles=n`
    .wrapper {
      height: 100%;
      width: 100%;
      line-height: 0;
    }
    .wrapper > * {
      height: 100%;
      width: 100%;
    }
  `;m([w({type:Boolean})],s.prototype,"useCssColor",2);s=m([c("obi-chevron-right-google")],s);
