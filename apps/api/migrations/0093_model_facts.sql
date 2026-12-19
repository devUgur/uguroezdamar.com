-- What a provider says about each of its models when its list is loaded: context window, whether it calls tools,
-- and its price. A JSON object by model id. Until now only the ids were kept, so the router learned from a refusal
-- that a model has no tools, and counted a model without a listed price at the safety estimate.
ALTER TABLE provider_credentials ADD COLUMN model_facts TEXT;
