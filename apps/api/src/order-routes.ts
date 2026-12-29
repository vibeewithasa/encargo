/**
 * Rutas de pedidos. Validan con los esquemas compartidos y delegan: las reglas son del dominio y la
 * atomicidad, del repositorio.
 */
import {
  addItem,
  applyItemOperation,
  changeOrderStatus,
  confirmDelivery,
  createOrderSchema,
  discardPreparedDelivery,
  orderActionSchema,
  orderListQuerySchema,
  orderParamsSchema,
  orderViewSchema,
  PAGE_SIZE,
  prepareDelivery,
  removeItem,
  statusChangeSchema,
  toOrderView,
  updateItem,
  updateOrder,
  updateOrderSchema,
  updatePreparedDelivery,
  type Order,
  type OrderActionInput,
  type OrderPage,
  type OrderView,
} from '@encargo/shared';
import express from 'express';
import { HttpError, parseInput } from './http-errors.ts';
import type { OrderOperation, OrderRepository } from './order-repository.ts';

const view = (order: Order): OrderView => orderViewSchema.parse(toOrderView(order));

const orderNotFound = () =>
  new HttpError(404, { code: 'ORDER_NOT_FOUND', message: 'El pedido no existe.' });

function toOperation(action: OrderActionInput): OrderOperation {
  switch (action.type) {
    case 'add_item':
      return (order, context) => addItem(order, action.input, context);
    case 'update_item':
      return (order, context) => updateItem(order, action.input, context);
    case 'remove_item':
      return (order, context) => removeItem(order, action.input, context);
    case 'apply_item_operation':
      return (order, context) => applyItemOperation(order, action.input, context);
    case 'prepare_delivery':
      return (order, context) => prepareDelivery(order, action.input, context);
    case 'update_prepared_delivery':
      return (order, context) => updatePreparedDelivery(order, action.input, context);
    case 'discard_prepared_delivery':
      return (order, context) => discardPreparedDelivery(order, action.input, context);
    case 'confirm_delivery':
      return (order, context) => confirmDelivery(order, action.input, context);
  }
}

export function orderRoutes(orders: OrderRepository) {
  const router = express.Router();
  router.use(express.json());

  async function change(orderId: string, operation: OrderOperation): Promise<OrderView> {
    const result = await orders.update(orderId, operation);
    if (!result) throw orderNotFound();
    if (!result.ok) throw new HttpError(409, result.error);
    return view(result.order);
  }

  router.get('/', async (request, response) => {
    const query = parseInput(orderListQuerySchema, request.query);
    const { orders: found, total } = await orders.list(query);
    const body: OrderPage = {
      items: found.map(view),
      page: query.page,
      pageSize: PAGE_SIZE,
      total,
      totalPages: Math.ceil(total / PAGE_SIZE),
    };
    response.json(body);
  });

  router.get('/:id', async (request, response) => {
    const { id } = parseInput(orderParamsSchema, request.params);
    const order = await orders.findById(id);
    if (!order) throw orderNotFound();
    response.json(view(order));
  });

  router.post('/', async (request, response) => {
    const input = parseInput(createOrderSchema, request.body);
    response.status(201).json(view(await orders.create(input)));
  });

  router.put('/:id', async (request, response) => {
    const { id } = parseInput(orderParamsSchema, request.params);
    const input = parseInput(updateOrderSchema, request.body);
    response.json(await change(id, (order, context) => updateOrder(order, input, context)));
  });

  router.patch('/:id/status', async (request, response) => {
    const { id } = parseInput(orderParamsSchema, request.params);
    const input = parseInput(statusChangeSchema, request.body);
    response.json(await change(id, (order, context) => changeOrderStatus(order, input, context)));
  });

  router.post('/:id/actions', async (request, response) => {
    const { id } = parseInput(orderParamsSchema, request.params);
    const action = parseInput(orderActionSchema, request.body);
    response.json(await change(id, toOperation(action)));
  });

  return router;
}
