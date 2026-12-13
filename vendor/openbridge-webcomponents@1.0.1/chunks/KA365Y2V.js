import{c as h,d as m,e as p}from"./DBQBQTHX.js";/**
 * @license
 * Copyright 2020 Google LLC
 * SPDX-License-Identifier: BSD-3-Clause
 */var v=Symbol.for(""),d=s=>{if(s?.r===v)return s?._$litStatic$};var _=(s,...t)=>({_$litStatic$:t.reduce((l,i,o)=>l+(e=>{if(e._$litStatic$!==void 0)return e._$litStatic$;throw Error(`Value passed to 'literal' function must be a 'literal' result: ${e}. Use 'unsafeStatic' to pass non-literal values, but
            take care to ensure page security.`)})(i)+s[o+1],s[0]),r:v}),S=new Map,u=s=>(t,...l)=>{let i=l.length,o,e,r=[],c=[],n,a=0,$=!1;for(;a<i;){for(n=t[a];a<i&&(e=l[a],(o=d(e))!==void 0);)n+=o+t[++a],$=!0;a!==i&&c.push(e),r.push(n),a++}if(a===i&&r.push(t[i]),$){let f=r.join("$$lit$$");(t=S.get(f))===void 0&&(r.raw=r,S.set(f,t=r)),l=c}return s(t,...l)},w=u(h),b=u(m),y=u(p);export{_ as a,w as b};
