import crypto from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { db } from './database/client.js';
import { webhookDeliveries, webhooks } from './database/schema.js';

export const WEBHOOK_EVENTS=['message.received','message.sent','bot.reply','session.connected','session.disconnected','campaign.updated'] as const;
export type WebhookEvent=typeof WEBHOOK_EVENTS[number];

export async function listWebhooks(sessionId:string){return db.select().from(webhooks).where(eq(webhooks.sessionId,sessionId)).orderBy(desc(webhooks.createdAt));}
export async function createWebhook(sessionId:string,input:{name:string;url:string;secret?:string|null;events:string[]}){
  return (await db.insert(webhooks).values({sessionId,name:input.name,url:input.url,secret:input.secret??null,events:input.events,active:true}).returning())[0];
}
export async function updateWebhook(sessionId:string,id:string,input:Partial<{name:string;url:string;secret:string|null;events:string[];active:boolean}>){
  return (await db.update(webhooks).set({...input,updatedAt:new Date()}).where(and(eq(webhooks.id,id),eq(webhooks.sessionId,sessionId))).returning())[0];
}
export async function deleteWebhook(sessionId:string,id:string){await db.delete(webhooks).where(and(eq(webhooks.id,id),eq(webhooks.sessionId,sessionId)));}
export async function listDeliveries(sessionId:string,limit=100){
  return db.select({id:webhookDeliveries.id,webhookId:webhookDeliveries.webhookId,event:webhookDeliveries.event,status:webhookDeliveries.status,responseStatus:webhookDeliveries.responseStatus,attempts:webhookDeliveries.attempts,deliveredAt:webhookDeliveries.deliveredAt,createdAt:webhookDeliveries.createdAt,url:webhooks.url,name:webhooks.name}).from(webhookDeliveries).innerJoin(webhooks,eq(webhookDeliveries.webhookId,webhooks.id)).where(eq(webhooks.sessionId,sessionId)).orderBy(desc(webhookDeliveries.createdAt)).limit(limit);
}

export async function dispatchWebhook(sessionId:string,event:WebhookEvent,payload:Record<string,unknown>){
  const hooks=await db.select().from(webhooks).where(and(eq(webhooks.sessionId,sessionId),eq(webhooks.active,true)));
  for(const hook of hooks){
    const events=(hook.events??[]) as string[]; if(events.length && !events.includes(event)) continue;
    const delivery=(await db.insert(webhookDeliveries).values({webhookId:hook.id,event,payload,status:'pending'}).returning())[0];
    void deliver(delivery.id,hook.url,hook.secret,event,payload,0);
  }
}

async function deliver(id:string,url:string,secret:string|null,event:string,payload:Record<string,unknown>,attempt:number){
  const body=JSON.stringify({id,event,timestamp:new Date().toISOString(),data:payload});
  try{
    const headers:Record<string,string>={'content-type':'application/json','x-webhook-event':event,'x-webhook-id':id};
    if(secret) headers['x-webhook-signature']='sha256='+crypto.createHmac('sha256',secret).update(body).digest('hex');
    const response=await fetch(url,{method:'POST',headers,body,signal:AbortSignal.timeout(10000)});
    const responseBody=(await response.text()).slice(0,5000);
    if(response.ok){await db.update(webhookDeliveries).set({status:'delivered',responseStatus:response.status,responseBody,attempts:attempt+1,deliveredAt:new Date(),nextAttemptAt:null}).where(eq(webhookDeliveries.id,id));return;}
    throw new Error(`HTTP ${response.status}: ${responseBody.slice(0,500)}`);
  }catch(error){
    const next=attempt+1; if(next>=4){await db.update(webhookDeliveries).set({status:'failed',responseBody:error instanceof Error?error.message:String(error),attempts:next}).where(eq(webhookDeliveries.id,id));return;}
    const delay=2000*Math.pow(2,attempt); await db.update(webhookDeliveries).set({status:'retrying',responseBody:error instanceof Error?error.message:String(error),attempts:next,nextAttemptAt:new Date(Date.now()+delay)}).where(eq(webhookDeliveries.id,id));
    setTimeout(()=>void deliver(id,url,secret,event,payload,next),delay);
  }
}
