/**
 * A utility function for combining multiple
 * functions with one argument.
 * 
 * It can be used for combining multiple
 * store enhancers into a one function.
 * Without any function, the argument is returned as is.
 * 
 * @param fns 
 */
const compose = <R>( ...fns: Array<( a: R ) => R> ): ( a: R ) => R => {
    if ( fns.length === 0 ) {
        return ( a: R ) => a
    }

    return fns.reduce( ( prevFn, nextFn ) => ( ...args: any ) => prevFn( nextFn( ...args as [ any ] ) ) )
}

export default compose