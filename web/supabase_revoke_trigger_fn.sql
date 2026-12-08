-- create_web_profile() runs only as the auth.users trigger. Nobody needs to call it
-- through /rest/v1/rpc; the trigger keeps working (EXECUTE is checked when a trigger
-- is created, not when it fires). The quota functions stay callable: the app calls
-- them with the signed-in user's token.
revoke execute on function public.create_web_profile() from public, anon, authenticated;
