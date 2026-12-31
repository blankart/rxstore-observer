import { of } from 'rxjs'
import { filter, ignoreElements, map, mapTo, tap, withLatestFrom } from 'rxjs/operators'
import createRxStore from '../create-rx-store'
import applyMiddleware from '../apply-middleware'
import combineReducers from '../combine-reducers'
import compose from '../compose'
import ofType from '../of-type'
import { RxStoreMiddleware } from '../../types'

type Act = { type: string }

const counter = ( state: any = 0, action: Act ): any => {
    if ( action.type === 'BOOM' ) {
        throw new Error( 'boom' )
    }
    return action.type === 'INC' ? state + 1 : state
}

describe( 'error handling', () => {
    beforeEach( () => jest.useFakeTimers( 'modern' ) )
    afterEach( () => {
        jest.clearAllTimers()
        jest.useRealTimers()
    } )

    test( 'A reducer error is thrown to the caller and the store survives', () => {
        const store = createRxStore( counter )
        const listener = jest.fn()
        store.subscribe( listener )
        expect( () => store.dispatch( { type: 'BOOM' } ) ).toThrow( 'boom' )
        expect( store.getState() ).toBe( 0 )
        expect( listener ).not.toBeCalled()
        store.dispatch( { type: 'INC' } )
        expect( store.getState() ).toBe( 1 )
        expect( listener ).toBeCalledTimes( 1 )
    } )

    test( 'A throwing listener stays subscribed and does not stop the others', () => {
        const store = createRxStore( counter )
        const failing = jest.fn( () => { throw new Error( 'listener' ) } )
        const other = jest.fn()
        store.subscribe( failing )
        store.subscribe( other )
        store.dispatch( { type: 'INC' } )
        expect( other ).toBeCalledTimes( 1 )
        expect( () => jest.runOnlyPendingTimers() ).toThrow( 'listener' )
        store.dispatch( { type: 'INC' } )
        expect( failing ).toBeCalledTimes( 2 )
        expect( other ).toBeCalledTimes( 2 )
    } )

    test( 'A failing effect does not stop the other effects', () => {
        const seen = jest.fn()
        const store = createRxStore( counter, undefined, [
            () => { throw new Error( 'factory' ) },
            action$ => action$.pipe( ofType( 'BAD' ), map( (): Act => { throw new Error( 'effect' ) } ) ),
            action$ => action$.pipe( ofType( 'INC' ), tap( seen ), ignoreElements() ),
        ] )
        expect( () => jest.runOnlyPendingTimers() ).toThrow( 'factory' )
        store.dispatch( { type: 'BAD' } )
        expect( () => jest.runOnlyPendingTimers() ).toThrow( 'effect' )
        store.dispatch( { type: 'INC' } )
        expect( seen ).toBeCalledTimes( 1 )
    } )

    test( 'An effect stays alive when dispatching its action fails', () => {
        const store = createRxStore( counter, undefined, [
            action$ => action$.pipe(
                filter( action => action.type === 'FIRE' || action.type === 'FIRE_BAD' ),
                map( action => ( { type: action.type === 'FIRE' ? 'INC' : 'BOOM' } ) )
            ),
        ] )
        store.dispatch( { type: 'FIRE_BAD' } )
        expect( () => jest.runOnlyPendingTimers() ).toThrow( 'boom' )
        store.dispatch( { type: 'FIRE' } )
        expect( store.getState() ).toBe( 1 )
    } )
} )

describe( 'dispatch order', () => {
    test( 'Listeners receive actions in dispatch order and state updates immediately', () => {
        const order: string[] = []
        const store = createRxStore( counter, undefined, [
            action$ => action$.pipe( ofType( 'A' ), mapTo( { type: 'INC' } ) ),
        ] )
        store.subscribe( action => order.push( action.type ) )
        const action = { type: 'A' }
        expect( store.dispatch( action ) ).toBe( action )
        expect( order ).toEqual( [ 'A', 'INC' ] )

        let stateAfterNested = 0
        store.subscribe( ( { type } ) => {
            if ( type === 'C' ) {
                store.dispatch( { type: 'INC' } )
                stateAfterNested = store.getState()
            }
        } )
        store.dispatch( { type: 'C' } )
        expect( stateAfterNested ).toBe( 2 )
        expect( order ).toEqual( [ 'A', 'INC', 'C', 'INC' ] )
    } )

    test( 'action$.next dispatches', () => {
        const store = createRxStore( counter, undefined, [
            ( action$: any, state$ ) => action$.pipe(
                ofType( 'A' ),
                withLatestFrom( state$ ),
                tap( () => action$.next( { type: 'INC' } ) ),
                ignoreElements()
            ),
        ] )
        store.dispatch( { type: 'A' } )
        expect( store.getState() ).toBe( 1 )
    } )
} )

describe( 'initial state', () => {
    test( 'Falsy initial states are kept', () => {
        /** The store types only describe object states. */
        const create = createRxStore as any
        expect( create( ( s = 7 ) => s, 0 ).getState() ).toBe( 0 )
        expect( create( ( s = 'x' ) => s, '' ).getState() ).toBe( '' )
        expect( create( ( s = true ) => s, false ).getState() ).toBe( false )
        expect( create( ( s = 7 ) => s, null ).getState() ).toBe( 7 )
    } )

    test( 'Partial states are filled by combineReducers', () => {
        const reducer = combineReducers<{ a: number, b: number }, Act>( { a: counter, b: counter } )
        expect( createRxStore( reducer, { a: 5 } as any ).getState() ).toEqual( { a: 5, b: 0 } )
    } )
} )

describe( 'combineReducers references', () => {
    const reducer = combineReducers<{ a: number }, Act>( { a: counter } )

    test( 'Keeps the previous object when nothing changed', () => {
        const state = { a: 1 }
        expect( reducer( state, { type: 'zz' } ) ).toBe( state )
        expect( reducer( state, { type: 'INC' } ) ).not.toBe( state )
    } )

    test( 'Returns a new object when the key set differs', () => {
        const state = { a: 1, extra: 2 }
        expect( reducer( state, { type: 'zz' } ) ).toEqual( { a: 1 } )
    } )
} )

describe( 'enhancers', () => {
    test( 'compose without functions returns its argument', () => {
        const value = {}
        expect( compose()( value ) ).toBe( value )
    } )

    test( 'applyMiddleware works without middlewares', () => {
        const store = createRxStore( counter, undefined, undefined, applyMiddleware<any, Act>() )
        store.dispatch( { type: 'INC' } )
        expect( store.getState() ).toBe( 1 )
    } )

    test( 'Actions emitted by effects at startup go through middlewares', () => {
        const seen = jest.fn()
        const middleware: RxStoreMiddleware = () => next => action => {
            seen( action.type )
            return next( action )
        }
        const enhancer = compose<any>( applyMiddleware( middleware ), applyMiddleware( middleware ) )
        const store = createRxStore( counter, undefined, [ () => of( { type: 'INC' } ) ], enhancer )
        expect( seen.mock.calls ).toEqual( [ [ 'INC' ], [ 'INC' ] ] )
        expect( store.getState() ).toBe( 1 )
    } )
} )
