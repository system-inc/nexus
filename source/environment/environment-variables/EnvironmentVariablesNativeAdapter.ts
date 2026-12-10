/*
 * This process's environment variables as Node holds them, through `process.env`: the variables Node's and the test
 * environment hand in, and the only code there that reads or changes them. Each read is of the variables as they are
 * now, so a value set a moment ago, by this program or by code that writes `process.env` itself as it hydrates its
 * secrets, is seen, and a program this process starts inherits what is set here.
 */

// Dependencies - Nexus
import type { EnvironmentVariablesAdapterInterface } from '@nexus/source/environment/EnvironmentVariables';

export const EnvironmentVariablesNativeAdapter: EnvironmentVariablesAdapterInterface = {
    get: function(name) {
        return process.env[name];
    },
    all: function() {
        return process.env;
    },
    set: function(name, value) {
        if(value === undefined) {
            Reflect.deleteProperty(process.env, name);
        }
        else {
            process.env[name] = value;
        }
    },
};
