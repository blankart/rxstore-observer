import { BehaviorSubject, Subject, defer } from 'rxjs'
import { 
    RxStore, 
    EffectFunction, 
    SubscribeFunction, 
    RxReducer,  
    RxStoreEnhancer,
    AnyAction,
} from '../types'

/**
 * Throws the error asynchronously, so that it is still reported
 * without interrupting the store.
 */
const reportError = ( error: unknown ) => {
    setTimeout( () => { throw error } )
}

/**
 * Function for creating an RxJS Store.
 * 
 * @param {RxReducer<S, T>} rootReducer 
 * @param {S} initialState
 * 
 * @return {RxStore<S, T, SubscribeFunction, EffectFunction>} generated store
 */
const createRxStore = <
    S extends Record<string, any>,
    T extends AnyAction,
    U extends Array<EffectFunction<S, T>>
>(
    rootReducer: RxReducer<S, T>,
    initialState?: S,
    effects?: U,
    enhancer?: RxStoreEnhancer<S, T>,
): RxStore<S, T> => {
    if ( typeof rootReducer !== 'function' ) {
        throw new Error( `Invalid reducer parameter. Reducer must be of type \`function\`. But found: \`${ rootReducer }\`` )
    }

    if ( enhancer && ( typeof enhancer !== 'function' ) ) {
        throw new Error( 'Invalid enhancer function. Enhancer must be of type `function`' )
    }

    /**
     * Allow enhancers to overwrite the existing creator function.
     */
    if ( enhancer ) {
        return enhancer( createRxStore )( rootReducer, initialState, effects ) as RxStore<S, T>
    }

    /**
     * The reducer always runs once with the INIT action, so that
     * missing values of a partial initial state get their defaults.
     * \`null\` and \`undefined\` mean that no initial state was passed.
     */
    const startingState = rootReducer(
        ( initialState === null ? undefined : initialState ) as S,
        { type: '@@RXSTORE/INIT' } as unknown as T
    )

    /**
     * State handlers. This allows us to store all global states
     * into a single entity. Ideally, global state is of type object.
     * 
     * BehaviorSubject is used to subscribe to state changes. 
     */
    const state$ = new BehaviorSubject<S>( startingState )
    const getState = () => state$.getValue()

    /**
     * Actions are objects which has a type and a payload.
     * They are published to this stream after the state has
     * been changed by the reducer.
     */
    const notifications$ = new Subject<T>()
    const queue: T[] = []
    let isDraining = false

    const subscribe = ( subscribeFunction: SubscribeFunction<T> ): () => void => {
        const subscription = notifications$.subscribe( {
            next: newAction => {
                try {
                    subscribeFunction( newAction )
                } catch ( error ) {
                    reportError( error )
                }
            }
        } )
        return () => subscription.unsubscribe() 
    }

    const dispatch = ( action: T ) => {
        /**
         * A reducer error is thrown to the caller and leaves
         * the state unchanged.
         */
        const nextState = rootReducer( getState(), action )
        queue.push( action )
        state$.next( nextState )

        /**
         * Actions dispatched while notifying are queued, so that
         * every listener receives them in dispatch order.
         */
        if ( ! isDraining ) {
            isDraining = true
            try {
                while ( queue.length ) {
                    notifications$.next( queue.shift() as T )
                }
            } finally {
                isDraining = false
            }
        }

        return action
    }

    const storeConfig = { getState, subscribe, dispatch }

    /**
     * Action stream passed to the effects. Calling \`next\` on it
     * dispatches the action.
     */
    const action$: Subject<T> = Subject.create( {
        next: ( action: T ) => storeConfig.dispatch( action ),
        error: reportError,
        complete: () => { return },
    }, notifications$ )

    /**
     * Side effects handler. Every effect is subscribed on its own,
     * so that a failing effect does not stop the others.
     */
    if ( effects ) {
        effects.forEach( effect => {
            defer( () => effect( action$, state$ ) ).subscribe( {
                next: nextAction => {
                    try {
                        storeConfig.dispatch( nextAction )
                    } catch ( error ) {
                        reportError( error )
                    }
                },
                error: reportError,
            } )
        } )
    }

    return storeConfig
}

export default createRxStore