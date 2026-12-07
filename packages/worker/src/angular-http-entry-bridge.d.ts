export declare function handleRequest(
	request: Request,
	env: Env,
	ctx?: Pick<ExecutionContext, 'waitUntil'>,
): Promise<Response>
