/** Erro de entrada/uso: o CLI mostra a mensagem e sai com código 2. */
export class InputError extends Error {
  override name = 'InputError';
}
