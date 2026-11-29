import { crearStoreMemoria } from '../api/_lib/store-memoria.js';
import { probarContrato } from './contrato-store.js';

probarContrato('memoria', () => crearStoreMemoria());
