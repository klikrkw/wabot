import type { Server as HTTPServer } from 'node:http';
import { Server } from 'socket.io';
import { db } from '../database/client.js';
import { authSessions, users } from '../database/schema.js';
import { and, eq, gt } from 'drizzle-orm';
function cookieValue(header:string|undefined,name:string){if(!header)return;const part=header.split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='));return part?.slice(name.length+1)}
export function createSocketServer(server:HTTPServer){
 const io=new Server(server,{cors:{origin:true,credentials:true}});
 io.use(async(socket,next)=>{try{const sid=cookieValue(socket.handshake.headers.cookie,'wa_sid');if(!sid)return next(new Error('Unauthorized'));const rows=await db.select({id:users.id}).from(authSessions).innerJoin(users,eq(authSessions.userId,users.id)).where(and(eq(authSessions.id,sid),gt(authSessions.expiresAt,new Date()),eq(users.active,true))).limit(1);if(!rows[0])return next(new Error('Unauthorized'));next()}catch(e){next(e as Error)}});
 io.on('connection',socket=>{socket.on('whatsapp.join',(sessionId:string)=>socket.join(`whatsapp:${sessionId}`));});return io;
}
