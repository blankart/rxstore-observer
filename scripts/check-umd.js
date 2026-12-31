/**
 * Checks that the built UMD files work from a script tag with only rxjs loaded.
 * Run `npm run build` first.
 */
const assert = require( 'assert' )
const fs = require( 'fs' )
const path = require( 'path' )
const vm = require( 'vm' )

const root = path.resolve( __dirname, '..' )
const files = [ 'dist/rxstore-observer.js', 'dist/rxstore-observer.min.js' ]
const options = { timeout: 5000 }

/** A decorated model, with the decorators applied by hand. */
const app = `
( function () {
    const { RxModel, State, ActionMethod, createRxStore } = RxStoreObserver
    class Counter {
        constructor() { this.counter = 0 }
        increment() { this.counter++ }
    }
    State( Counter.prototype, 'counter' )
    ActionMethod( Counter.prototype, 'increment', Object.getOwnPropertyDescriptor( Counter.prototype, 'increment' ) )
    const { reducer, actions } = new RxModel( Counter )
    const store = createRxStore( reducer )
    store.dispatch( actions.increment() )
    return store.getState().counter
} )()
`

const pkg = JSON.parse( fs.readFileSync( path.join( root, 'package.json' ), 'utf8' ) )
assert( ! Object.keys( pkg.dependencies ).includes( 'typescript' ), 'typescript must not be a runtime dependency' )

files.forEach( file => {
    const filePath = path.join( root, file )
    if ( ! fs.existsSync( filePath ) ) {
        console.error( `Missing ${ file }. Run \`npm run build\` first.` )
        process.exit( 1 )
    }

    const context = vm.createContext( { rxjs: { ...require( 'rxjs' ), operators: require( 'rxjs/operators' ) } } )
    vm.runInContext( fs.readFileSync( filePath, 'utf8' ), context, { ...options, filename: filePath } )
    assert.strictEqual( vm.runInContext( app, context, options ), 1, `${ file }: counter should be 1` )
    console.log( `ok ${ file }` )
} )
