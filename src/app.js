
import express from 'express';

import { createStore } from './store.js';
import { ToolError, errorHandler } from './errors.js';

import { validateRequest } from './validation.js';
import { resolveCaller } from './auth.js';

import {
  toolRegistry,
  getToolDefinitions,
} from './tools/registry.js';

export function createApp({
  store = createStore(),
} = {}) {
  const app = express();

  app.disable('x-powered-by');

  app.use(express.json({ limit: '10mb' }));

  app.locals.store = store;

  // Discover available tools and their argument schemas.
  app.get('/tools', (req, res) => {
    res.json(getToolDefinitions());
  });

  // Central entry point for every tool invocation.
  app.post('/tools/:toolName', (req, res) => {
    const tool = toolRegistry.get(
      req.params.toolName
    );

    if (!tool) {
      throw new ToolError(
        'not_found',
        'Tool not found.'
      );
    }

    const request = validateRequest(req.body);

    const caller = resolveCaller(store, request);

    const data = tool.handler(
      store,
      caller,
      request.args
    );

    res.json({
      ok: true,
      data,
    });
  });

  app.post('/reset', (req, res) => {
    store.reset();

    res.json({
      ok: true,
      data: {},
    });
  });

  app.use((req, res, next) => {
    next(
      new ToolError(
        'not_found',
        'Endpoint not found.'
      )
    );
  });

  app.use(errorHandler);

  return app;
}
