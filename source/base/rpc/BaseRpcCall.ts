// Dependencies - Nexus
import type { BaseRpcEnvelopeInterface } from '@nexus/source/base/rpc/BaseRpcEnvelope';
import type { JsonArrayInterface, JsonObjectInterface } from '@nexus/source/serialization/json/types/JsonTypes';

/**
 * Object that represents a remote procedure call.
 * Used as a transport to send RPC calls to the server.
 */
export interface BaseRpcCallInterface<
    MetadataType extends JsonObjectInterface = JsonObjectInterface,
> extends BaseRpcEnvelopeInterface<MetadataType> {
    readonly type: 'request';

    // The name of the procedure to call.
    readonly procedure: string;

    // The arguments to pass to the procedure.
    readonly arguments: JsonArrayInterface;
}

export function isBaseRpcCall(object: unknown): object is BaseRpcCallInterface {
    if(typeof object !== 'object' || object === null) {
        return false;
    }

    const record = object as Record<string, unknown>;

    if(record.type !== 'request') {
        return false;
    }
    if(typeof record.procedure !== 'string') {
        return false;
    }
    if(!Array.isArray(record.arguments)) {
        return false;
    }

    return true;
}
