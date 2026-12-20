/** Erros que o HTTP traduz em código de estado. Qualquer outro erro sai como 500 genérico. */
export class BusyError extends Error {
  constructor() {
    super('Já existe uma operação de backup ou restauro em curso.');
  }
}

/** Pedido recusado pela validação: a mensagem é segura para o cliente. */
export class InvalidRequestError extends Error {}
