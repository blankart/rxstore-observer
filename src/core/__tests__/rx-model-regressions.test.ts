import { Observable } from 'rxjs'
import { mapTo } from 'rxjs/operators'
import { Injectable, RxModel, ActionMethod, ActionType, State, Effect } from '../rx-model'
import createRxStore from '../create-rx-store'
import combineReducers from '../combine-reducers'
import ofType from '../of-type'

describe( 'ActionMethod', () => {
    test( 'Does not execute the method at decoration time', () => {
        const body = jest.fn()
        class Model { @ActionMethod go() { body() } }
        new RxModel( Model )
        expect( body ).not.toBeCalled()
    } )

    test( 'Allows names and texts containing the word Promise', () => {
        expect( () => {
            class Model {
                @State note = ''
                @ActionMethod setPromised() { this.note = 'Promise kept' }
            }
            return Model
        } ).not.toThrow()
    } )

    test.each( [
        function() { return Promise.resolve() },
        new Function( 'return __awaiter(this)' ),
        new Function( 'return _asyncToGenerator(this)' ),
    ] )( 'Rejects promise based source %#', value => {
        expect( () => ActionMethod( {}, 'go', { value: value as any } ) ).toThrow( 'synchronous' )
    } )

    test( 'The reducer rejects a method returning a thenable', () => {
        const later = () => ( { then: () => undefined } )
        class Model {
            @State n = 0
            @ActionMethod go(): any { this.n = 1; return later() }
        }
        const { reducer, actions } = new RxModel<any, any>( Model )
        const store = createRxStore( reducer )
        expect( () => store.dispatch( actions.go() ) ).toThrow( 'synchronous' )
        expect( store.getState() ).toEqual( { n: 0 } )
    } )

    test( 'Classes with the same name do not collide', () => {
        const create = () => {
            class Twin {
                @State n = 0
                @ActionType( 'inc' ) incType: string
                @ActionMethod inc() { this.n++ }
            }
            return new RxModel<any, any>( Twin )
        }
        const first = create()
        const second = create()
        expect( first.actions.inc().type ).toBe( '[Twin] inc' )
        expect( second.actions.inc().type ).toBe( '[Twin#2] inc' )
        const store = createRxStore( combineReducers( { first: first.reducer, second: second.reducer } ) )
        store.dispatch( first.actions.inc() )
        expect( store.getState() ).toEqual( { first: { n: 1 }, second: { n: 0 } } )
    } )

    test( 'model.actions only holds functions', () => {
        class Model {
            @ActionType( 'go' ) goType: string
            @ActionMethod go() { return }
        }
        expect( Object.keys( new RxModel( Model ).actions ) ).toEqual( [ 'go' ] )
    } )
} )

describe( 'this inside a model', () => {
    test( 'Plain fields, getters and inherited helpers work', () => {
        class Parent {
            help() { return 1 }
        }
        class Model extends Parent {
            @State n = 0
            step = 5
            get double() { return this.step * 2 }
            @ActionMethod go() { this.n = this.step + this.double + this.help() }
        }
        const { reducer, actions } = new RxModel<any, any>( Model )
        expect( reducer( undefined, actions.go() ) ).toEqual( { n: 16 } )
    } )

    test( 'Action types of inherited methods can be declared in a subclass', () => {
        class ParentModel {
            @State n = 0
            @ActionMethod inc() { this.n++ }
        }
        class ChildModel extends ParentModel {
            @State seen = false
            @ActionType( 'inc' ) incType: string
            @ActionMethod see() { this.seen = true }
            @Effect watch( action$: Observable<any> ) {
                return action$.pipe( ofType( this.incType ), mapTo( this.see() ) )
            }
        }
        const { reducer, actions, effects } = new RxModel<any, any>( ChildModel )
        const store = createRxStore( reducer, undefined, effects )
        store.dispatch( actions.inc() )
        expect( store.getState() ).toEqual( { n: 1, seen: true } )
    } )

    test( 'Injected services keep their own fields, also when inherited', () => {
        @Injectable
        class Api {
            base = '/api'
            url() { return this.base }
        }
        @Injectable
        class Parent {
            constructor( protected api: Api ) {}
        }
        class Model extends Parent {
            @State url = ''
            @ActionMethod go() { this.url = this.api.url() }
        }
        const { reducer, actions } = new RxModel<any, any>( Model )
        expect( reducer( undefined, actions.go() ) ).toEqual( { url: '/api' } )
    } )

    test( 'Unknown constructor parameter types are tolerated', () => {
        class Model {
            constructor( public value?: unknown ) {}
        }
        Reflect.defineMetadata( 'design:paramtypes', [ undefined ], Model )
        expect( () => Injectable( Model ) ).not.toThrow()
    } )

    test( 'A dependency which is not injectable gives a warning', () => {
        const warn = jest.spyOn( console, 'warn' ).mockImplementation( () => undefined )
        class Plain {}
        class Model {
            constructor( public plain: any ) {}
        }
        Reflect.defineMetadata( 'design:paramtypes', [ Plain ], Model )
        Injectable( Model )
        expect( warn ).toBeCalledWith( expect.stringContaining( 'Plain is not an injectable class' ) )
        warn.mockRestore()
    } )
} )

describe( 'model reducer', () => {
    class Model {
        @State n = 0
        @State v = 0
        @ActionMethod go() { this.v = 1 }
    }
    const { reducer, actions } = new RxModel<any, any>( Model )

    test( 'Returns the same reference for unrelated actions', () => {
        const state = { n: 1, v: 0, extra: true }
        expect( reducer( state, { type: 'zz' } as any ) ).toBe( state )
        expect( reducer( state, actions.go() ) ).not.toBe( state )
    } )

    test( 'Fills fields missing from an older state and keeps extra keys', () => {
        expect( reducer( { n: 3, extra: true }, actions.go() ) ).toEqual( { n: 3, v: 1, extra: true } )
        expect( createRxStore( reducer, { n: 3 } ).getState() ).toEqual( { n: 3, v: 0 } )
    } )
} )
