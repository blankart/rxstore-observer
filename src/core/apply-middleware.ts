import { AnyAction, RxDispatch, RxReducer, RxStore, RxStoreCreator, RxStoreEnhancer, RxStoreMiddleware } from '../types'
import { ReplaySubject } from 'rxjs'
import { mergeMap } from 'rxjs/operators'
import compose from './compose'

/**
 * Utility function for composing a middleware function
 * from multiple sources.
 * 
 * @param {...Array<RxStoreMiddleware<any, any>>} middlewares 
 * @return {RxStoreMiddleware<S, T>} composed middleware.
 */
const applyMiddleware = <
    S extends Record<string, any>,
    T extends AnyAction
>( ...middlewares: Array<RxStoreMiddleware<any, any>> ): RxStoreEnhancer<S, T> => {
    return ( creator: RxStoreCreator<S, T> ): RxStoreCreator<S, T> => {
        return ( reducer: RxReducer<S, T>, initialState: S | undefined, effects ): RxStore<S, T> => {
            /**
             * Effects only start once the middlewares are in place,
             * so that actions emitted at startup go through them.
             */
            const ready$ = new ReplaySubject<void>( 1 )
            const gatedEffects = effects && effects.map( effect => 
                ( ...streams: Parameters<typeof effect> ) => ready$.pipe( mergeMap( () => effect( ...streams ) ) )
            )
            const store = creator( reducer, initialState, gatedEffects )
            let dispatch: RxDispatch<any> = () => { throw new Error( `Dispatch function is still being constructed inside the enhancer function.` ) }
            const middlewareMap = middlewares.map( middleware => middleware( { getState: store.getState, dispatch: ( action, ...args ) => dispatch( action, ...args ) } as RxStore<S, T> ) )
            dispatch = compose<typeof dispatch>( ...middlewareMap as [ typeof dispatch ] )( store.dispatch )
            store.dispatch = dispatch
            ready$.next()
            return store
        }
    }
}

export default applyMiddleware