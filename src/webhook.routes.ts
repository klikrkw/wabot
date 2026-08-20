import { Router } from 'express';
import { z } from 'zod';
import { authMiddleware } from './auth.js';
import { createWebhook, deleteWebhook, listDeliveries, listWebhooks, updateWebhook, WEBHOOK_EVENTS } from './webhook.service.js';
const router=Router(); router.use(authMiddleware); const sid=z.string().min(1).max(100);
router.get('/:sessionId',async(req,res)=>res.json({data:await listWebhooks(sid.parse(req.params.sessionId))}));
router.get('/:sessionId/deliveries',async(req,res)=>res.json({data:await listDeliveries(sid.parse(req.params.sessionId))}));
router.post('/:sessionId',async(req,res)=>{const b=z.object({name:z.string().min(1).max(150),url:z.string().url(),secret:z.string().max(255).optional().nullable(),events:z.array(z.enum(WEBHOOK_EVENTS)).default([])}).parse(req.body);res.status(201).json({data:await createWebhook(sid.parse(req.params.sessionId),b)});});
router.patch('/:sessionId/:id',async(req,res)=>{const b=z.object({name:z.string().min(1).max(150).optional(),url:z.string().url().optional(),secret:z.string().max(255).nullable().optional(),events:z.array(z.enum(WEBHOOK_EVENTS)).optional(),active:z.boolean().optional()}).parse(req.body);const data=await updateWebhook(sid.parse(req.params.sessionId),req.params.id,b);if(!data)return res.status(404).json({message:'Webhook tidak ditemukan'});res.json({data});});
router.delete('/:sessionId/:id',async(req,res)=>{await deleteWebhook(sid.parse(req.params.sessionId),req.params.id);res.json({message:'Webhook dihapus'});});
export function createWebhookRouter(){return router;}
