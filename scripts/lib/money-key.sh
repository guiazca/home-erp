# Routes that record money require an idempotency key (financial audit, FIN-009).
# keyed <path> <json object>: the body with a new key when the route needs one.
keyed() {
  case "$1" in
    /finance/transactions/expense | /finance/transactions/income | /finance/transactions/transfer | \
      /finance/transactions/card-payment | /finance/transactions/card-refund | /finance/transactions/installment-purchase)
      printf '{"idempotencyKey":"smoke-%s-%s%s",%s' "$(date +%s)" "$RANDOM" "$RANDOM" "${2#\{}" ;;
    *) printf '%s' "$2" ;;
  esac
}
