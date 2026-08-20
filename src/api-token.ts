import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { and, eq, gt } from 'drizzle-orm';
import { db } from './database/client.js';
import { apiTokens, users } from './database/schema.js';

export type TokenUser = { id:string; username:string; displayName:string; role:'admin'|'operator' };
const hashToken = (token:string) => crypto.createHash('sha256').update(token).digest('hex');
export async function createApiToken(userId:string,name:string,expiresAt?:Date|null){
  const raw='wabot_'+crypto.randomBytes(32).toString('base64url');
  await db.insert(apiTokens).values({userId,name,tokenHash:hashToken(raw),tokenPrefix:raw.slice(0,14),expiresAt:expiresAt??null});
  return raw;
}
export async function listApiTokens(userId:string){return db.select({id:apiTokens.id,name:apiTokens.name,tokenPrefix:apiTokens.tokenPrefix,active:apiTokens.active,lastUsedAt:apiTokens.lastUsedAt,expiresAt:apiTokens.expiresAt,createdAt:apiTokens.createdAt}).from(apiTokens).where(eq(apiTokens.userId,userId)).orderBy(apiTokens.createdAt);}
export async function revokeApiToken(userId:string,id:string){await db.update(apiTokens).set({active:false,updatedAt:new Date()}).where(and(eq(apiTokens.id,id),eq(apiTokens.userId,userId)));}
export async function apiTokenMiddleware(req:Request & {apiUser?:TokenUser},res:Response,next:NextFunction){
  try{
    const auth=req.header('authorization'); const token=auth?.startsWith('Bearer ')?auth.slice(7).trim():'';
    if(!token) return res.status(401).json({message:'Bearer token required'});
    const rows=await db.select({tokenId:apiTokens.id,userId:users.id,username:users.username,displayName:users.displayName,role:users.role,expiresAt:apiTokens.expiresAt}).from(apiTokens).innerJoin(users,eq(apiTokens.userId,users.id)).where(and(eq(apiTokens.tokenHash,hashToken(token)),eq(apiTokens.active,true),eq(users.active,true))).limit(1);
    const row=rows[0]; if(!row || (row.expiresAt && row.expiresAt<=new Date())) return res.status(401).json({message:'Invalid or expired API token'});
    await db.update(apiTokens).set({lastUsedAt:new Date()}).where(eq(apiTokens.id,row.tokenId));
    req.apiUser={id:row.userId,username:row.username,displayName:row.displayName,role:row.role as 'admin'|'operator'}; next();
  }catch(e){next(e)}
}
