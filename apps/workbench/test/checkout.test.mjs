import test from "node:test";
import assert from "node:assert/strict";
import {checkoutGate} from "../checkout.mjs";
const origin="https://pages.example.invalid",p={id:"site-id",current:2,title:"图纸",sitePrice:"price_test01"};
function response(){return {writeHead(status,headers){this.status=status;this.headers=headers;},end(value){this.body=value;}}}
test("付费版按浏览器凭证、已支付订单、价格与版本放行，退款和未付款拒绝",async()=>{
 let session,calls=0;
 async function provider(url,opts){
  calls++;assert.equal(new URL(url).origin,"https://api.stripe.com");
  if(opts.method==="POST"){
    session={created:Math.floor(Date.now()/1000),id:"cs_test_abc123",url:"https://checkout.stripe.com/c/pay/cs_test_abc123",status:"open",payment_status:"unpaid",mode:"payment",
      client_reference_id:opts.body.get("client_reference_id"),metadata:{site:opts.body.get("metadata[site]"),version:opts.body.get("metadata[version]")},
      line_items:{data:[{price:{id:opts.body.get("line_items[0][price]")},quantity:1}]},payment_intent:{latest_charge:{paid:true,amount_refunded:0,disputed:false}}};
  }
  return Response.json(session);
 }
 let gate=checkoutGate(origin,"fixture",provider);const req=(method="GET",cookie="")=>({method,headers:{origin,cookie}});
 let r=response();assert.equal(await gate.check(req(),r,p,"/p/site-id/"),true);assert.equal(r.status,402);assert.equal(calls,0);
 r=response();await gate.check(req("POST"),r,p,"/p/site-id/__checkout");assert.equal(r.status,303);
 const cookie=r.headers["Set-Cookie"].split(";")[0];assert.match(r.headers["Set-Cookie"],/HttpOnly/);
 r=response();await gate.check(req("GET",cookie),r,p,"/p/site-id/index.html");assert.equal(r.status,402);
 session.status="complete";session.payment_status="paid";assert.equal(await gate.check(req("GET",cookie),response(),p,"/p/site-id/"),false);
 r=response();await gate.check(req("GET",cookie),r,{...p,current:3},"/p/site-id/");assert.equal(r.status,402);
 gate=checkoutGate(origin,"fixture",provider);session.payment_intent.latest_charge.amount_refunded=100;
 r=response();await gate.check(req("GET",cookie),r,p,"/p/site-id/");assert.equal(r.status,402);
 const cross=req("POST");cross.headers.origin="https://elsewhere.invalid";r=response();await gate.check(cross,r,p,"/p/site-id/__checkout");assert.equal(r.status,403);
});
