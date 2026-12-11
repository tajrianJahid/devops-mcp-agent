# Webhook delivery failures

Use this when customers report that webhook deliveries are missing or failing.

## Check the response code

- 401 or 403: the receiver rejected the request. Check the shared secret or signature header and whether the customer rotated their token.
- 404: the templated URL rendered to a path that does not exist. Preview the rendered URL and check for missing template values.
- 5xx or timeout: the receiver is down or slow. Check its health endpoint and retry with back-off.

## Check the webhook filter

If deliveries are missing rather than failing, the event may not match the webhook filter. Confirm the entity ID and event type are on the filter list.

## Retry safely

Retry failed deliveries with exponential back-off and an idempotency key, so receivers do not process the same event twice.
